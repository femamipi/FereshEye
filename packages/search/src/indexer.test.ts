import { describe, expect, it, vi } from 'vitest';
import type { PropertySearchDocument } from './contracts.js';
import {
  PostgresSearchReindexRepository,
  SearchIndexerRunner,
  type SearchProjectionClaim,
  type SearchProjectionRepository,
} from './indexer.js';

const document: PropertySearchDocument = {
  schemaVersion: 1,
  propertyId: '51000000-0000-4000-8000-000000000001',
  normalizedAddress: '123 Sample St',
  stateCode: 'LA',
  countyName: 'Orleans',
  propertyType: 'single_family',
  lifecycleStage: 'lead',
  dataConfidenceScore: 0.91,
  updatedAt: '2026-07-25T00:00:00.000Z',
};

function repositoryWith(claims: SearchProjectionClaim[]): SearchProjectionRepository {
  return {
    claim: vi.fn().mockResolvedValue(claims),
    complete: vi.fn().mockResolvedValue(true),
    fail: vi.fn().mockResolvedValue(true),
  };
}

describe('SearchIndexerRunner', () => {
  it('acknowledges matching bulk writes and advances the cache epoch once', async () => {
    const claims = [
      { propertyId: document.propertyId, generation: 3, document },
      {
        propertyId: '52000000-0000-4000-8000-000000000002',
        generation: 2,
        document: null,
      },
    ];
    const repository = repositoryWith(claims);
    const gateway = {
      apply: vi.fn().mockResolvedValue([
        { propertyId: claims[0]!.propertyId, succeeded: true },
        { propertyId: claims[1]!.propertyId, succeeded: true },
      ]),
    };
    const epoch = { advance: vi.fn().mockResolvedValue(undefined) };

    await expect(
      new SearchIndexerRunner(repository, gateway, epoch, 'indexer-1').runOnce(),
    ).resolves.toEqual({
      claimed: 2,
      indexed: 1,
      deleted: 1,
      failed: 0,
      staleCompletions: 0,
      dependencyFailure: false,
    });
    expect(repository.complete).toHaveBeenCalledTimes(2);
    expect(epoch.advance).toHaveBeenCalledOnce();
  });

  it('releases every claim with a sanitized code when bulk transport fails', async () => {
    const repository = repositoryWith([
      { propertyId: document.propertyId, generation: 3, document },
    ]);
    const epoch = { advance: vi.fn() };
    const runner = new SearchIndexerRunner(
      repository,
      { apply: vi.fn().mockRejectedValue(new Error('secret endpoint')) },
      epoch,
      'indexer-1',
    );

    await expect(runner.runOnce()).resolves.toMatchObject({ failed: 1 });
    expect(repository.fail).toHaveBeenCalledWith(
      expect.anything(),
      'indexer-1',
      'SEARCH_UNAVAILABLE',
    );
    expect(epoch.advance).not.toHaveBeenCalled();
  });

  it('rejects malformed bulk outcomes instead of acknowledging the wrong generation', async () => {
    const repository = repositoryWith([
      { propertyId: document.propertyId, generation: 3, document },
    ]);
    const runner = new SearchIndexerRunner(
      repository,
      {
        apply: vi.fn().mockResolvedValue([
          {
            propertyId: '52000000-0000-4000-8000-000000000002',
            succeeded: true,
          },
        ]),
      },
      { advance: vi.fn() },
      'indexer-1',
    );

    await runner.runOnce();
    expect(repository.complete).not.toHaveBeenCalled();
    expect(repository.fail).toHaveBeenCalledWith(
      expect.anything(),
      'indexer-1',
      'SEARCH_UNAVAILABLE',
    );
  });

  it('does not clear a newer outbox generation after a stale completion', async () => {
    const repository = repositoryWith([
      { propertyId: document.propertyId, generation: 3, document },
    ]);
    vi.mocked(repository.complete).mockResolvedValue(false);
    const epoch = { advance: vi.fn() };
    const runner = new SearchIndexerRunner(
      repository,
      { apply: vi.fn().mockResolvedValue([{ propertyId: document.propertyId, succeeded: true }]) },
      epoch,
      'indexer-1',
    );

    await expect(runner.runOnce()).resolves.toMatchObject({ staleCompletions: 1 });
    expect(epoch.advance).toHaveBeenCalledOnce();
  });
});

describe('PostgresSearchReindexRepository', () => {
  it('uses bounded UUID-keyset batches', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          enqueued_count: 500,
          next_cursor: '51000000-0000-4000-8000-000000000001',
        },
      ],
    });
    const repository = new PostgresSearchReindexRepository({ query } as never);
    await expect(repository.enqueue(null, 500)).resolves.toEqual({
      enqueuedCount: 500,
      nextCursor: '51000000-0000-4000-8000-000000000001',
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('enqueue_property_search_reindex'), [
      null,
      500,
    ]);
  });
});
