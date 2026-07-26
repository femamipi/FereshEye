import type { Pool } from 'pg';
import { propertySearchDocumentSchema, type PropertySearchDocument } from './contracts.js';
import type {
  OpenSearchPropertyGateway,
  SearchProjectionOperation,
  SearchProjectionOutcome,
} from './opensearch.js';

interface ClaimRow {
  property_id: string;
  generation: string | number;
  document: unknown | null;
}

export interface SearchProjectionClaim {
  propertyId: string;
  generation: number;
  document: PropertySearchDocument | null;
}

export interface SearchProjectionRepository {
  claim(workerName: string, limit: number, leaseSeconds: number): Promise<SearchProjectionClaim[]>;
  complete(claim: SearchProjectionClaim, workerName: string): Promise<boolean>;
  fail(claim: SearchProjectionClaim, workerName: string, errorCode: string): Promise<boolean>;
}

export class PostgresSearchProjectionRepository implements SearchProjectionRepository {
  public constructor(private readonly pool: Pick<Pool, 'query'>) {}

  public async claim(
    workerName: string,
    limit: number,
    leaseSeconds: number,
  ): Promise<SearchProjectionClaim[]> {
    const result = await this.pool.query<ClaimRow>(
      `SELECT property_id, generation, document
       FROM claim_property_search_projections($1, $2, $3);`,
      [workerName, limit, leaseSeconds],
    );
    return result.rows.map((row) => {
      const generation = Number(row.generation);
      if (!Number.isSafeInteger(generation) || generation < 1) {
        throw new Error('Search projection generation exceeds safe integer range');
      }
      return {
        propertyId: row.property_id,
        generation,
        document: row.document === null ? null : propertySearchDocumentSchema.parse(row.document),
      };
    });
  }

  public async complete(claim: SearchProjectionClaim, workerName: string): Promise<boolean> {
    const result = await this.pool.query<{ completed: boolean }>(
      `SELECT complete_property_search_projection($1, $2, $3) AS completed;`,
      [claim.propertyId, claim.generation, workerName],
    );
    return result.rows[0]?.completed ?? false;
  }

  public async fail(
    claim: SearchProjectionClaim,
    workerName: string,
    errorCode: string,
  ): Promise<boolean> {
    const result = await this.pool.query<{ failed: boolean }>(
      `SELECT fail_property_search_projection($1, $2, $3, $4) AS failed;`,
      [claim.propertyId, claim.generation, workerName, errorCode],
    );
    return result.rows[0]?.failed ?? false;
  }
}

export interface SearchReindexBatch {
  enqueuedCount: number;
  nextCursor: string | null;
}

export class PostgresSearchReindexRepository {
  public constructor(private readonly pool: Pick<Pool, 'query'>) {}

  public async enqueue(afterPropertyId: string | null, limit: number): Promise<SearchReindexBatch> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 10_000) {
      throw new TypeError('Reindex batch size must be between 1 and 10000');
    }
    const result = await this.pool.query<{
      enqueued_count: number;
      next_cursor: string | null;
    }>(
      `SELECT enqueued_count, next_cursor
       FROM enqueue_property_search_reindex($1, $2);`,
      [afterPropertyId, limit],
    );
    return {
      enqueuedCount: result.rows[0]?.enqueued_count ?? 0,
      nextCursor: result.rows[0]?.next_cursor ?? null,
    };
  }
}

export interface SearchCacheEpoch {
  advance(): Promise<void>;
}

export interface SearchIndexerRunResult {
  claimed: number;
  indexed: number;
  deleted: number;
  failed: number;
  staleCompletions: number;
  dependencyFailure: boolean;
}

export class SearchIndexerRunner {
  public constructor(
    private readonly repository: SearchProjectionRepository,
    private readonly gateway: Pick<OpenSearchPropertyGateway, 'apply'>,
    private readonly cacheEpoch: SearchCacheEpoch,
    private readonly workerName: string,
    private readonly batchSize = 250,
    private readonly leaseSeconds = 120,
  ) {
    if (!workerName.trim() || workerName.length > 200) {
      throw new TypeError('Search indexer worker name must be present and at most 200 characters');
    }
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) {
      throw new TypeError('Search indexer batch size must be between 1 and 1000');
    }
    if (!Number.isInteger(leaseSeconds) || leaseSeconds < 10 || leaseSeconds > 3600) {
      throw new TypeError('Search indexer lease must be between 10 and 3600 seconds');
    }
  }

  public async runOnce(): Promise<SearchIndexerRunResult> {
    const claims = await this.repository.claim(this.workerName, this.batchSize, this.leaseSeconds);
    const result: SearchIndexerRunResult = {
      claimed: claims.length,
      indexed: 0,
      deleted: 0,
      failed: 0,
      staleCompletions: 0,
      dependencyFailure: false,
    };
    if (!claims.length) return result;

    let outcomes: SearchProjectionOutcome[];
    try {
      outcomes = await this.gateway.apply(claims.map(toOperation));
      assertCompleteOutcomes(claims, outcomes);
    } catch {
      await Promise.all(
        claims.map((claim) => this.repository.fail(claim, this.workerName, 'SEARCH_UNAVAILABLE')),
      );
      return { ...result, failed: claims.length, dependencyFailure: true };
    }

    const outcomeByProperty = new Map(outcomes.map((outcome) => [outcome.propertyId, outcome]));
    let mutatedIndex = false;
    for (const claim of claims) {
      const outcome = outcomeByProperty.get(claim.propertyId)!;
      if (!outcome.succeeded) {
        await this.repository.fail(claim, this.workerName, outcome.errorCode ?? 'SEARCH_REJECTED');
        result.failed += 1;
        continue;
      }
      mutatedIndex = true;
      const completed = await this.repository.complete(claim, this.workerName);
      if (!completed) {
        result.staleCompletions += 1;
        continue;
      }
      if (claim.document) result.indexed += 1;
      else result.deleted += 1;
    }
    if (mutatedIndex) await this.cacheEpoch.advance();
    return result;
  }
}

function toOperation(claim: SearchProjectionClaim): SearchProjectionOperation {
  return {
    propertyId: claim.propertyId,
    generation: claim.generation,
    document: claim.document,
  };
}

function assertCompleteOutcomes(
  claims: SearchProjectionClaim[],
  outcomes: SearchProjectionOutcome[],
): void {
  if (outcomes.length !== claims.length) {
    throw new Error('OpenSearch bulk response did not match the claimed projection count');
  }
  const expected = new Set(claims.map((claim) => claim.propertyId));
  const actual = new Set(outcomes.map((outcome) => outcome.propertyId));
  if (actual.size !== outcomes.length || actual.size !== expected.size) {
    throw new Error('OpenSearch bulk response contained duplicate or missing property identifiers');
  }
  for (const propertyId of actual) {
    if (!expected.has(propertyId)) {
      throw new Error('OpenSearch bulk response contained an unexpected property identifier');
    }
  }
}
