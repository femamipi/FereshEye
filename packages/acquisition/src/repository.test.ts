import { describe, expect, it, vi } from 'vitest';
import {
  AcquisitionRepository,
  CheckpointConflictError,
  SourceNotApprovedError,
} from './repository.js';

describe('acquisition repository', () => {
  it('loads only an approved source and validates its configuration', async () => {
    const query = vi.fn().mockResolvedValue({
      rowCount: 1,
      rows: [
        {
          data_source_id: '13000000-0000-4000-8000-000000000001',
          source_name: 'Parish Assessor',
          source_type: 'assessor',
          license_type: 'public_record',
          redistribution_allowed: true,
          commercial_use_allowed: true,
          connector_type: 'arcgis_feature_service',
          base_url: 'https://example.gov/arcgis/layer/',
          configuration: { recordType: 'assessor.parcel' },
          credential_secret_ref: null,
          approval_status: 'approved',
          approved_by: 'compliance@example.com',
          approved_at: new Date('2026-07-24T18:00:00Z'),
          enabled: true,
          rate_limit_per_minute: 60,
          request_timeout_ms: 30_000,
          max_response_bytes: 10_485_760,
          max_pages_per_run: 100,
          max_records_per_run: 100_000,
        },
      ],
    });
    const repository = new AcquisitionRepository({ query } as never);

    const source = await repository.getApprovedSource('13000000-0000-4000-8000-000000000001');

    expect(source).toMatchObject({
      sourceName: 'Parish Assessor',
      license: { commercialUseAllowed: true },
      config: { connectorType: 'arcgis_feature_service', enabled: true },
    });
    expect(query.mock.calls[0]?.[0]).toContain("ds.status = 'active'");
    expect(query.mock.calls[0]?.[0]).toContain("config.approval_status = 'approved'");
  });

  it('rejects unavailable or unapproved source rows', async () => {
    const repository = new AcquisitionRepository({
      query: vi.fn().mockResolvedValue({ rowCount: 0, rows: [] }),
    } as never);

    await expect(
      repository.getApprovedSource('13000000-0000-4000-8000-000000000099'),
    ).rejects.toBeInstanceOf(SourceNotApprovedError);
  });

  it('creates a running job and completes it once', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });
    const repository = new AcquisitionRepository({ query } as never);

    const jobId = await repository.startJob('13000000-0000-4000-8000-000000000001', 'incremental');
    await repository.finishJob(jobId, {
      status: 'succeeded',
      recordsRead: 10,
      recordsInserted: 8,
      recordsUpdated: 2,
      recordsDuplicate: 3,
      recordsFailed: 0,
      errorSummary: null,
      sourceSnapshotUri: 'https://example.gov/snapshot',
    });

    expect(jobId).toMatch(/^[0-9a-f-]{36}$/);
    expect(query.mock.calls[0]?.[0]).toContain("'running'");
    expect(query.mock.calls[1]?.[0]).toContain("status = 'running'");
    expect(query.mock.calls[1]?.[1]?.slice(1, 8)).toEqual(['succeeded', 10, 8, 2, 3, 0, null]);
  });

  it('reads and advances checkpoints with optimistic concurrency', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ stream_name: 'parcels', cursor: { offset: 10 }, version: '4' }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });
    const repository = new AcquisitionRepository({ query } as never);

    await expect(
      repository.getCheckpoint('13000000-0000-4000-8000-000000000001', 'parcels'),
    ).resolves.toEqual({ streamName: 'parcels', cursor: { offset: 10 }, version: 4 });
    await expect(
      repository.saveCheckpoint({
        dataSourceId: '13000000-0000-4000-8000-000000000001',
        streamName: 'parcels',
        cursor: { offset: 20 },
        expectedVersion: 4,
        ingestionJobId: '14000000-0000-4000-8000-000000000001',
        lastRecordObservedAt: '2026-07-24T18:00:00Z',
      }),
    ).resolves.toBe(5);
    expect(query.mock.calls[1]?.[0]).toContain('AND version = $7');
  });

  it('rejects a lost checkpoint race', async () => {
    const repository = new AcquisitionRepository({
      query: vi.fn().mockResolvedValue({ rowCount: 0, rows: [] }),
    } as never);

    await expect(
      repository.saveCheckpoint({
        dataSourceId: '13000000-0000-4000-8000-000000000001',
        streamName: 'parcels',
        cursor: { offset: 20 },
        expectedVersion: 4,
        ingestionJobId: '14000000-0000-4000-8000-000000000001',
        lastRecordObservedAt: null,
      }),
    ).rejects.toBeInstanceOf(CheckpointConflictError);
  });
});
