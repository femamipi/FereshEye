import { describe, expect, it, vi } from 'vitest';
import { parseSourceRecord, type AcquisitionPage, type SourceConnector } from './contracts.js';
import { AcquisitionRunner } from './runner.js';

const source = {
  dataSourceId: '13000000-0000-4000-8000-000000000001',
  sourceName: 'Parish Assessor',
  sourceType: 'assessor',
  license: {
    type: 'public_record',
    redistributionAllowed: true,
    commercialUseAllowed: true,
  },
  config: {
    dataSourceId: '13000000-0000-4000-8000-000000000001',
    connectorType: 'arcgis_feature_service' as const,
    baseUrl: 'https://example.gov/layer/',
    configuration: {},
    credentialSecretRef: null,
    approvalStatus: 'approved' as const,
    approvedBy: 'compliance@example.com',
    approvedAt: '2026-07-24T18:00:00.000Z',
    enabled: true,
    rateLimitPerMinute: 60,
    requestTimeoutMs: 30_000,
    maxResponseBytes: 10_485_760,
    maxPagesPerRun: 3,
    maxRecordsPerRun: 10,
  },
};

const record = parseSourceRecord({
  sourceRecordKey: 'parcel-1',
  recordType: 'assessor.parcel',
  payload: { parcel_id: 'parcel-1' },
  sourceUri: 'https://example.gov/layer/query',
  observedAt: '2026-07-24T10:00:00Z',
  license: source.license,
  metadata: {},
});

function connector(pages: AcquisitionPage[]): SourceConnector {
  return {
    connectorType: 'arcgis_feature_service',
    async *read() {
      yield* pages;
    },
  };
}

describe('acquisition runner', () => {
  it('runs bounded pages, advances checkpoint versions, and completes metrics', async () => {
    const repository = {
      getApprovedSource: vi.fn().mockResolvedValue(source),
      getCheckpoint: vi
        .fn()
        .mockResolvedValue({ streamName: 'parcels', cursor: { offset: 1 }, version: 4 }),
      startJob: vi.fn().mockResolvedValue('14000000-0000-4000-8000-000000000001'),
      persistPage: vi
        .fn()
        .mockResolvedValueOnce({ inserted: 1, duplicates: 0, checkpointVersion: 5 })
        .mockResolvedValueOnce({ inserted: 0, duplicates: 1, checkpointVersion: 6 }),
      finishJob: vi.fn().mockResolvedValue(undefined),
    };
    const metrics = {
      pagePersisted: vi.fn(),
      runCompleted: vi.fn(),
      runFailed: vi.fn(),
    };
    const runner = new AcquisitionRunner(
      repository,
      () =>
        connector([
          { records: [record], nextCursor: { offset: 2 }, sourceSnapshotUri: record.sourceUri },
          { records: [record], nextCursor: null, sourceSnapshotUri: record.sourceUri },
        ]),
      metrics,
    );

    await expect(
      runner.run({ dataSourceId: source.dataSourceId, streamName: 'parcels' }),
    ).resolves.toEqual({
      ingestionJobId: '14000000-0000-4000-8000-000000000001',
      status: 'succeeded',
      pagesRead: 2,
      recordsRead: 2,
      recordsInserted: 1,
      duplicateRecords: 1,
      checkpointVersion: 6,
    });
    expect(repository.persistPage.mock.calls[0]?.[0].expectedCheckpointVersion).toBe(4);
    expect(repository.persistPage.mock.calls[1]?.[0].expectedCheckpointVersion).toBe(5);
    expect(repository.finishJob).toHaveBeenCalledWith(
      '14000000-0000-4000-8000-000000000001',
      expect.objectContaining({
        status: 'succeeded',
        recordsRead: 2,
        recordsInserted: 1,
        recordsUpdated: 0,
        recordsDuplicate: 1,
      }),
    );
    expect(metrics.pagePersisted).toHaveBeenCalledTimes(2);
    expect(metrics.runCompleted).toHaveBeenCalledOnce();
    expect(metrics.runFailed).not.toHaveBeenCalled();
  });

  it('marks a run partial without advancing the failed page', async () => {
    const repository = {
      getApprovedSource: vi.fn().mockResolvedValue(source),
      getCheckpoint: vi.fn().mockResolvedValue(null),
      startJob: vi.fn().mockResolvedValue('14000000-0000-4000-8000-000000000001'),
      persistPage: vi
        .fn()
        .mockResolvedValueOnce({ inserted: 1, duplicates: 0, checkpointVersion: 1 })
        .mockRejectedValueOnce(new Error('database unavailable')),
      finishJob: vi.fn().mockResolvedValue(undefined),
    };
    const metrics = {
      pagePersisted: vi.fn(),
      runCompleted: vi.fn(),
      runFailed: vi.fn(),
    };
    const runner = new AcquisitionRunner(
      repository,
      () =>
        connector([
          { records: [record], nextCursor: { offset: 1 }, sourceSnapshotUri: null },
          { records: [record], nextCursor: null, sourceSnapshotUri: null },
        ]),
      metrics,
    );

    await expect(
      runner.run({ dataSourceId: source.dataSourceId, streamName: 'parcels' }),
    ).rejects.toThrow('database unavailable');
    expect(repository.finishJob).toHaveBeenCalledWith(
      '14000000-0000-4000-8000-000000000001',
      expect.objectContaining({
        status: 'partial',
        recordsRead: 2,
        recordsInserted: 1,
        recordsFailed: 1,
        errorSummary: expect.objectContaining({ type: 'Error' }),
      }),
    );
    expect(metrics.runFailed).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'partial', retryable: false }),
    );
  });

  it('persists a continuation checkpoint and retries instead of advancing a bounded run', async () => {
    const repository = {
      getApprovedSource: vi.fn().mockResolvedValue(source),
      getCheckpoint: vi.fn().mockResolvedValue(null),
      startJob: vi.fn().mockResolvedValue('14000000-0000-4000-8000-000000000001'),
      persistPage: vi.fn().mockResolvedValue({ inserted: 1, duplicates: 0, checkpointVersion: 1 }),
      finishJob: vi.fn().mockResolvedValue(undefined),
    };
    const metrics = {
      pagePersisted: vi.fn(),
      runCompleted: vi.fn(),
      runFailed: vi.fn(),
    };
    const runner = new AcquisitionRunner(
      repository,
      () =>
        connector([{ records: [record], nextCursor: { offset: 100 }, sourceSnapshotUri: null }]),
      metrics,
    );

    await expect(
      runner.run({ dataSourceId: source.dataSourceId, streamName: 'parcels' }),
    ).rejects.toMatchObject({ retryable: true });
    expect(repository.persistPage).toHaveBeenCalledWith(
      expect.objectContaining({ nextCursor: { offset: 100 } }),
    );
    expect(repository.finishJob).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        status: 'partial',
        errorSummary: expect.objectContaining({
          type: 'SourceHttpError',
          retryable: true,
        }),
      }),
    );
    expect(metrics.runCompleted).not.toHaveBeenCalled();
  });

  it('rejects a connector mismatch before creating a job', async () => {
    const repository = {
      getApprovedSource: vi.fn().mockResolvedValue(source),
      getCheckpoint: vi.fn(),
      startJob: vi.fn(),
      persistPage: vi.fn(),
      finishJob: vi.fn(),
    };
    const runner = new AcquisitionRunner(repository, () => ({
      ...connector([]),
      connectorType: 'socrata',
    }));

    await expect(
      runner.run({ dataSourceId: source.dataSourceId, streamName: 'parcels' }),
    ).rejects.toThrow('Connector factory returned');
    expect(repository.startJob).not.toHaveBeenCalled();
  });

  it('marks duplicate-only persisted work partial and isolates metric failures', async () => {
    const repository = {
      getApprovedSource: vi.fn().mockResolvedValue(source),
      getCheckpoint: vi.fn().mockResolvedValue(null),
      startJob: vi.fn().mockResolvedValue('14000000-0000-4000-8000-000000000001'),
      persistPage: vi
        .fn()
        .mockResolvedValueOnce({ inserted: 0, duplicates: 1, checkpointVersion: 1 })
        .mockRejectedValueOnce(new Error('database unavailable')),
      finishJob: vi.fn().mockResolvedValue(undefined),
    };
    const metrics = {
      pagePersisted: vi.fn().mockRejectedValue(new Error('metrics unavailable')),
      runCompleted: vi.fn(),
      runFailed: vi.fn().mockRejectedValue(new Error('metrics unavailable')),
    };
    const runner = new AcquisitionRunner(
      repository,
      () =>
        connector([
          { records: [record], nextCursor: { offset: 1 }, sourceSnapshotUri: null },
          { records: [record], nextCursor: null, sourceSnapshotUri: null },
        ]),
      metrics,
    );

    await expect(
      runner.run({ dataSourceId: source.dataSourceId, streamName: 'parcels' }),
    ).rejects.toThrow('database unavailable');
    expect(repository.finishJob).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ status: 'partial', recordsDuplicate: 1 }),
    );
  });

  it('does not let completion metrics change a successful result', async () => {
    const repository = {
      getApprovedSource: vi.fn().mockResolvedValue(source),
      getCheckpoint: vi.fn().mockResolvedValue(null),
      startJob: vi.fn().mockResolvedValue('14000000-0000-4000-8000-000000000001'),
      persistPage: vi.fn().mockResolvedValue({ inserted: 1, duplicates: 0, checkpointVersion: 1 }),
      finishJob: vi.fn().mockResolvedValue(undefined),
    };
    const runner = new AcquisitionRunner(repository, () => connector([]), {
      pagePersisted: vi.fn(),
      runCompleted: vi.fn().mockRejectedValue(new Error('metrics unavailable')),
      runFailed: vi.fn(),
    });

    await expect(
      runner.run({ dataSourceId: source.dataSourceId, streamName: 'parcels' }),
    ).resolves.toMatchObject({ status: 'succeeded' });
    expect(repository.finishJob).toHaveBeenCalledOnce();
  });
});
