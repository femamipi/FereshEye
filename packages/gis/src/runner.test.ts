import { describe, expect, it, vi } from 'vitest';
import { SpatialEnrichmentLeaseConflictError, SpatialRunner } from './runner.js';

function repository() {
  return {
    startRun: vi
      .fn()
      .mockResolvedValue({ runId: 'run-1', status: 'running', acquired: true, leaseGeneration: 1 }),
    renewLease: vi.fn().mockResolvedValue(undefined),
    listPropertyIds: vi
      .fn()
      .mockResolvedValueOnce(['10000000-0000-4000-8000-000000000001'])
      .mockResolvedValueOnce([]),
    enrichCoordinates: vi.fn().mockResolvedValue({ processed: 1, canonicalUpdated: 1 }),
    assignNeighborhoods: vi.fn().mockResolvedValue(1),
    assignSchools: vi.fn().mockResolvedValue(1),
    calculateCrimeStatistics: vi.fn().mockResolvedValue(1),
    enrichEnvironmentalRisks: vi.fn().mockResolvedValue({
      floodRisksUpdated: 1,
      hazardExposuresUpdated: 2,
      environmentalRisksUpdated: 3,
    }),
    finishRun: vi.fn().mockResolvedValue(undefined),
  };
}

describe('SpatialRunner', () => {
  it('processes bounded pages in dependency order and persists counters', async () => {
    const store = repository();
    const result = await new SpatialRunner(store as never, 'worker-1', 100, 60).run({
      ingestionJobId: '20000000-0000-4000-8000-000000000001',
      dataSourceId: '30000000-0000-4000-8000-000000000001',
      asOfDate: '2026-07-25',
    });

    expect(result).toMatchObject({
      status: 'succeeded',
      propertiesRead: 1,
      coordinatesUpdated: 1,
      neighborhoodsAssigned: 1,
      schoolsAssigned: 1,
      crimeStatisticsUpdated: 1,
      floodRisksUpdated: 1,
      hazardExposuresUpdated: 2,
      environmentalRisksUpdated: 3,
    });
    expect(store.listPropertyIds).toHaveBeenNthCalledWith(
      1,
      'run-1',
      'worker-1',
      1,
      '20000000-0000-4000-8000-000000000001',
      null,
      100,
    );
    expect(store.listPropertyIds).toHaveBeenNthCalledWith(
      2,
      'run-1',
      'worker-1',
      1,
      '20000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000001',
      100,
    );
    expect(store.finishRun).toHaveBeenCalledWith(
      'run-1',
      'worker-1',
      1,
      'succeeded',
      expect.objectContaining({ propertiesRead: 1 }),
    );
  });

  it('marks failed work and rethrows the original error for durable retry handling', async () => {
    const store = repository();
    store.assignSchools.mockRejectedValue(new TypeError('invalid school geometry'));
    const runner = new SpatialRunner(store as never, 'worker-1', 100, 60);

    await expect(
      runner.run({
        ingestionJobId: '20000000-0000-4000-8000-000000000001',
        dataSourceId: '30000000-0000-4000-8000-000000000001',
      }),
    ).rejects.toThrow('invalid school geometry');
    expect(store.finishRun).toHaveBeenCalledWith(
      'run-1',
      'worker-1',
      1,
      'failed',
      expect.anything(),
      'TypeError',
    );
  });

  it('returns a no-op result for completed runs and rejects active foreign leases', async () => {
    const complete = repository();
    complete.startRun.mockResolvedValue({
      runId: 'run-1',
      status: 'succeeded',
      acquired: false,
      leaseGeneration: 1,
    });
    await expect(
      new SpatialRunner(complete as never, 'worker-1').run({
        ingestionJobId: '20000000-0000-4000-8000-000000000001',
        dataSourceId: '30000000-0000-4000-8000-000000000001',
      }),
    ).resolves.toMatchObject({ status: 'already_succeeded', propertiesRead: 0 });

    const leased = repository();
    leased.startRun.mockResolvedValue({
      runId: 'run-2',
      status: 'running',
      acquired: false,
      leaseGeneration: 1,
    });
    await expect(
      new SpatialRunner(leased as never, 'worker-1').run({
        ingestionJobId: '20000000-0000-4000-8000-000000000001',
        dataSourceId: '30000000-0000-4000-8000-000000000001',
      }),
    ).rejects.toBeInstanceOf(SpatialEnrichmentLeaseConflictError);
  });

  it('rejects unsafe batch and lease settings', () => {
    expect(() => new SpatialRunner(repository() as never, 'worker-1', 1001, 60)).toThrow();
    expect(() => new SpatialRunner(repository() as never, 'worker-1', 100, 29)).toThrow();
  });
});
