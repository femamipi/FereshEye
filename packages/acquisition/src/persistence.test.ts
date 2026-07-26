import { describe, expect, it, vi } from 'vitest';
import { parseSourceRecord } from './contracts.js';
import { AcquisitionRepository } from './repository.js';

const firstRecord = parseSourceRecord({
  sourceRecordKey: 'parcel-1',
  recordType: 'assessor.parcel',
  payload: { parcel_id: 'parcel-1', value: 100000 },
  sourceUri: 'https://example.gov/parcels?offset=0',
  observedAt: '2026-07-24T10:00:00Z',
  license: {
    type: 'public_record',
    redistributionAllowed: true,
    commercialUseAllowed: true,
  },
  metadata: {},
});

const secondRecord = parseSourceRecord({
  ...firstRecord,
  sourceRecordKey: 'parcel-2',
  payload: { parcel_id: 'parcel-2', value: 120000 },
});

describe('raw acquisition persistence', () => {
  it('atomically inserts new records, counts duplicates, and advances the checkpoint', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rowCount: null, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ inserted: '1' }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: null, rows: [] });
    const release = vi.fn();
    const repository = new AcquisitionRepository({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query, release }),
    } as never);

    await expect(
      repository.persistPage({
        dataSourceId: '13000000-0000-4000-8000-000000000001',
        ingestionJobId: '14000000-0000-4000-8000-000000000001',
        streamName: 'parcels',
        records: [firstRecord, secondRecord],
        nextCursor: { offset: 2 },
        expectedCheckpointVersion: 0,
      }),
    ).resolves.toEqual({ inserted: 1, duplicates: 1, checkpointVersion: 1 });

    expect(query).toHaveBeenCalledTimes(4);
    const batchSql = String(query.mock.calls[1]?.[0]);
    expect(batchSql).toContain('jsonb_to_recordset');
    expect(batchSql).toContain('INSERT INTO source_record_deduplication');
    expect(batchSql).toContain('INSERT INTO raw_source_records');
    expect(batchSql).toContain('source_observed_at');
    expect(batchSql).toContain('license_snapshot');
    const batch = JSON.parse(String(query.mock.calls[1]?.[1]?.[2])) as Array<
      Record<string, unknown>
    >;
    expect(batch).toHaveLength(2);
    expect(batch[0]).toMatchObject({
      source_observed_at: '2026-07-24T10:00:00Z',
      source_metadata: {},
      license_snapshot: {
        type: 'public_record',
        redistributionAllowed: true,
        commercialUseAllowed: true,
      },
    });
    expect(query.mock.calls.map((call) => String(call[0])).join('\n')).not.toContain(
      'UPDATE raw_source_records',
    );
    expect(release).toHaveBeenCalledOnce();
  });

  it('rolls back the page and releases the client on persistence failure', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rowCount: null, rows: [] })
      .mockRejectedValueOnce(new Error('partition unavailable'))
      .mockResolvedValueOnce({ rowCount: null, rows: [] });
    const release = vi.fn();
    const repository = new AcquisitionRepository({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query, release }),
    } as never);

    await expect(
      repository.persistPage({
        dataSourceId: '13000000-0000-4000-8000-000000000001',
        ingestionJobId: '14000000-0000-4000-8000-000000000001',
        streamName: 'parcels',
        records: [firstRecord],
        nextCursor: null,
        expectedCheckpointVersion: 0,
      }),
    ).rejects.toThrow('partition unavailable');
    expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK;');
    expect(release).toHaveBeenCalledOnce();
  });

  it('keeps database round trips constant for a production-sized page', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rowCount: null, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ inserted: '5000' }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: null, rows: [] });
    const release = vi.fn();
    const repository = new AcquisitionRepository({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query, release }),
    } as never);
    const records = Array.from({ length: 5_000 }, (_, index) =>
      parseSourceRecord({
        ...firstRecord,
        sourceRecordKey: `parcel-${index}`,
        payload: { parcel_id: `parcel-${index}`, value: index },
      }),
    );

    await expect(
      repository.persistPage({
        dataSourceId: '13000000-0000-4000-8000-000000000001',
        ingestionJobId: '14000000-0000-4000-8000-000000000001',
        streamName: 'parcels',
        records,
        nextCursor: { offset: records.length },
        expectedCheckpointVersion: 0,
      }),
    ).resolves.toEqual({ inserted: 5_000, duplicates: 0, checkpointVersion: 1 });
    expect(query).toHaveBeenCalledTimes(4);
    expect(String(query.mock.calls[1]?.[0])).toContain('jsonb_to_recordset');
  });
});
