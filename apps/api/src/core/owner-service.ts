import { z } from 'zod';
import type { OwnerPortfolioProperty, OwnerResource, PropertyType } from '@eagleeye/shared';
import type { TenantTransactionRunner } from './database.js';

export const ownerSearchQuerySchema = z.object({
  query: z.string().trim().min(2).max(200),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const ownerIdParamsSchema = z.object({
  ownerId: z.string().uuid(),
});
export const ownerPortfolioQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().uuid().optional(),
});

interface OwnerRow {
  owner_id: string;
  normalized_name: string;
  display_name: string | null;
  owner_type: string;
  state_of_residence: string | null;
  is_absentee_owner: boolean | null;
  is_corporate_owner: boolean | null;
  is_trust: boolean | null;
  is_estate: boolean | null;
  portfolio_property_count: number | null;
  confidence_score: string | number | null;
}

interface PortfolioRow {
  property_id: string;
  normalized_address: string;
  city: string | null;
  state_code: 'LA' | 'CA';
  postal_code: string | null;
  property_type: PropertyType;
  record_status: 'active' | 'archived';
}

function ownerResource(row: OwnerRow): OwnerResource {
  return {
    ownerId: row.owner_id,
    normalizedName: row.normalized_name,
    displayName: row.display_name,
    ownerType: row.owner_type,
    stateOfResidence: row.state_of_residence,
    isAbsenteeOwner: row.is_absentee_owner,
    isCorporateOwner: row.is_corporate_owner,
    isTrust: row.is_trust,
    isEstate: row.is_estate,
    portfolioPropertyCount: row.portfolio_property_count,
    confidenceScore: row.confidence_score === null ? null : Number(row.confidence_score),
  };
}

export interface OwnerService {
  search(tenantId: string, query: string, limit: number): Promise<OwnerResource[]>;
  portfolio(
    tenantId: string,
    ownerId: string,
    limit: number,
    cursor?: string,
  ): Promise<{ items: OwnerPortfolioProperty[]; nextCursor: string | null }>;
}

export class PostgresOwnerService implements OwnerService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async search(tenantId: string, query: string, limit: number): Promise<OwnerResource[]> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<OwnerRow>(
        `SELECT owner_id, normalized_name, display_name, owner_type,
                state_of_residence, is_absentee_owner, is_corporate_owner,
                is_trust, is_estate, portfolio_property_count, confidence_score
         FROM owners
         WHERE normalized_name % $1 OR normalized_name ILIKE '%' || $1 || '%'
         ORDER BY similarity(normalized_name, $1) DESC, owner_id
         LIMIT $2;`,
        [query, limit],
      );
      return result.rows.map(ownerResource);
    });
  }

  public async portfolio(
    tenantId: string,
    ownerId: string,
    limit: number,
    cursor?: string,
  ): Promise<{ items: OwnerPortfolioProperty[]; nextCursor: string | null }> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<PortfolioRow>(
        `SELECT property_id, normalized_address, city, state_code,
                postal_code, property_type, record_status
         FROM properties
         WHERE current_owner_id = $1
           AND ($2::uuid IS NULL OR property_id > $2)
         ORDER BY property_id
         LIMIT $3;`,
        [ownerId, cursor ?? null, limit + 1],
      );
      const hasMore = result.rows.length > limit;
      const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
      const items = rows.map((row) => ({
        propertyId: row.property_id,
        normalizedAddress: row.normalized_address,
        city: row.city,
        stateCode: row.state_code,
        postalCode: row.postal_code,
        propertyType: row.property_type,
        recordStatus: row.record_status,
      }));
      return {
        items,
        nextCursor: hasMore ? (rows.at(-1)?.property_id ?? null) : null,
      };
    });
  }
}
