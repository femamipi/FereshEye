import { describe, expect, it, vi } from 'vitest';
import type { NormalizationProfile, RawRecordForNormalization } from './contracts.js';
import { classifyNormalizationError, NormalizationRunner } from './runner.js';

const raw: RawRecordForNormalization = {
  rawRecordId: '30000000-0000-4000-8000-000000000001',
  rawRecordIngestedAt: '2026-07-24T12:00:00.000Z',
  dataSourceId: '20000000-0000-4000-8000-000000000001',
  ingestionJobId: '40000000-0000-4000-8000-000000000001',
  sourceRecordKey: 'parcel-1',
  sourceRecordHash: 'a'.repeat(64),
  recordType: 'property',
  observedAt: '2026-07-24T11:00:00.000Z',
  payload: {
    address: '123 Main Street',
    city: 'Los Angeles',
    state: 'CA',
    zip: '90001',
    county_fips: '06037',
    apn: '123-456-789',
  },
};
const profile: NormalizationProfile = {
  profileId: '10000000-0000-4000-8000-000000000001',
  dataSourceId: raw.dataSourceId,
  version: 1,
  recordType: 'property',
  fieldMappings: {},
  autoMatchThreshold: 0.92,
  reviewThreshold: 0.75,
};

describe('NormalizationRunner', () => {
  it('classifies database failures by safe SQLSTATE only', () => {
    expect(classifyNormalizationError({ code: '23505', message: 'sensitive detail' })).toBe(
      'Postgres.23505',
    );
    expect(classifyNormalizationError(new Error('sensitive detail'))).toBe('Error');
    expect(classifyNormalizationError('sensitive detail')).toBe('UnknownNormalizationError');
  });

  it('normalizes, resolves, and persists records in bounded pages', async () => {
    const repository = fakeRepository();
    repository.listRawRecords.mockResolvedValueOnce([raw]).mockResolvedValueOnce([]);
    repository.getProfile.mockResolvedValue(profile);
    repository.findCandidatesBatch.mockResolvedValue([[]]);
    repository.persistBatch.mockResolvedValue([{ propertyId: 'p1', outcome: 'new' }]);
    const runner = new NormalizationRunner(repository as never, 'worker-1', 1, 60);

    await expect(
      runner.run({ ingestionJobId: raw.ingestionJobId, dataSourceId: raw.dataSourceId }),
    ).resolves.toMatchObject({
      status: 'succeeded',
      recordsRead: 1,
      recordsCreated: 1,
      recordsFailed: 0,
    });
    expect(repository.persistBatch).toHaveBeenCalledOnce();
    expect(repository.finishRun).toHaveBeenCalledWith(
      'run-1',
      'worker-1',
      expect.objectContaining({ recordsCreated: 1 }),
      'succeeded',
    );
  });

  it('isolates malformed records and completes the batch as partial', async () => {
    const repository = fakeRepository();
    repository.listRawRecords.mockResolvedValueOnce([{ ...raw, payload: {} }]);
    repository.getProfile.mockResolvedValue(profile);
    const runner = new NormalizationRunner(repository as never, 'worker-1', 250, 60);

    await expect(
      runner.run({ ingestionJobId: raw.ingestionJobId, dataSourceId: raw.dataSourceId }),
    ).resolves.toMatchObject({
      status: 'partial',
      recordsRead: 1,
      recordsFailed: 1,
    });
    expect(repository.markRawFailedBatch).toHaveBeenCalledWith([
      {
        raw: expect.objectContaining({ rawRecordId: raw.rawRecordId }),
        errorType: 'ZodError',
      },
    ]);
  });

  it('treats missing profiles as fatal configuration failures', async () => {
    const repository = fakeRepository();
    repository.listRawRecords.mockResolvedValueOnce([raw]);
    repository.getProfile.mockResolvedValue(null);
    const runner = new NormalizationRunner(repository as never, 'worker-1', 250, 60);

    await expect(
      runner.run({ ingestionJobId: raw.ingestionJobId, dataSourceId: raw.dataSourceId }),
    ).rejects.toMatchObject({ name: 'NormalizationProfileError' });
    expect(repository.markRawFailedBatch).not.toHaveBeenCalled();
    expect(repository.finishRun).toHaveBeenCalledWith(
      'run-1',
      'worker-1',
      expect.objectContaining({ recordsRead: 1, recordsFailed: 0 }),
      'failed',
      'NormalizationProfileError',
    );
  });

  it('does not repeat a completed run', async () => {
    const repository = fakeRepository();
    repository.startRun.mockResolvedValue({ runId: 'run-1', acquired: false, status: 'succeeded' });
    const runner = new NormalizationRunner(repository as never, 'worker-1');
    await expect(
      runner.run({ ingestionJobId: raw.ingestionJobId, dataSourceId: raw.dataSourceId }),
    ).resolves.toMatchObject({ status: 'already_succeeded' });
    expect(repository.listRawRecords).not.toHaveBeenCalled();
  });

  it('makes an overlapping active run retryable', async () => {
    const repository = fakeRepository();
    repository.startRun.mockResolvedValue({ runId: 'run-1', acquired: false, status: 'running' });
    const runner = new NormalizationRunner(repository as never, 'worker-1');

    await expect(
      runner.run({ ingestionJobId: raw.ingestionJobId, dataSourceId: raw.dataSourceId }),
    ).rejects.toMatchObject({ name: 'NormalizationRunLeaseConflictError' });
    expect(repository.listRawRecords).not.toHaveBeenCalled();
  });

  it('propagates persistence failures so durable orchestration can retry', async () => {
    const repository = fakeRepository();
    repository.listRawRecords.mockResolvedValueOnce([raw]);
    repository.getProfile.mockResolvedValue(profile);
    repository.findCandidatesBatch.mockResolvedValue([[]]);
    repository.persistBatch.mockRejectedValue({ code: '40001' });
    const runner = new NormalizationRunner(repository as never, 'worker-1');

    await expect(
      runner.run({ ingestionJobId: raw.ingestionJobId, dataSourceId: raw.dataSourceId }),
    ).rejects.toMatchObject({ code: '40001' });
    expect(repository.markRawFailedBatch).not.toHaveBeenCalled();
    expect(repository.finishRun).toHaveBeenCalledWith(
      'run-1',
      'worker-1',
      expect.objectContaining({ recordsRead: 1, recordsFailed: 0 }),
      'failed',
      'Postgres.40001',
    );
  });

  it('renews the lease while a page is still processing', async () => {
    vi.useFakeTimers();
    try {
      const repository = fakeRepository();
      repository.listRawRecords.mockResolvedValueOnce([raw]);
      repository.getProfile.mockResolvedValue(profile);
      repository.findCandidatesBatch.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve([[]]), 2_000)),
      );
      repository.persistBatch.mockResolvedValue([{ propertyId: 'p1', outcome: 'new' }]);
      const runner = new NormalizationRunner(repository as never, 'worker-1', 250, 3);
      const running = runner.run({
        ingestionJobId: raw.ingestionJobId,
        dataSourceId: raw.dataSourceId,
      });

      await vi.advanceTimersByTimeAsync(1_100);
      expect(repository.renewLease).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(running).resolves.toMatchObject({ status: 'succeeded' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('finalizes fatal cancellation as failed and preserves the error', async () => {
    const repository = fakeRepository();
    repository.listRawRecords.mockRejectedValue(new Error('database unavailable'));
    const runner = new NormalizationRunner(repository as never, 'worker-1');

    await expect(
      runner.run({ ingestionJobId: raw.ingestionJobId, dataSourceId: raw.dataSourceId }),
    ).rejects.toThrow('database unavailable');
    expect(repository.finishRun).toHaveBeenCalledWith(
      'run-1',
      'worker-1',
      expect.any(Object),
      'failed',
      'Error',
    );
  });
});

function fakeRepository() {
  return {
    startRun: vi.fn().mockResolvedValue({ runId: 'run-1', acquired: true, status: 'running' }),
    renewLease: vi.fn().mockResolvedValue(undefined),
    getProfile: vi.fn(),
    listRawRecords: vi.fn().mockResolvedValue([]),
    findCandidatesBatch: vi.fn(),
    persistBatch: vi.fn(),
    markRawFailedBatch: vi.fn().mockResolvedValue(undefined),
    finishRun: vi.fn().mockResolvedValue(undefined),
  };
}
