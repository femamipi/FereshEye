import { describe, expect, it, vi } from 'vitest';
import { NormalizationRepository } from './repository.js';

describe('NormalizationRepository', () => {
  it('uses database-clock lease claims and bounded keyset reads', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [{ normalization_run_id: 'run-1', status: 'running', acquired: true }],
      })
      .mockResolvedValueOnce({ rows: [] });
    const repository = new NormalizationRepository({ query } as never);

    await repository.startRun({
      ingestionJobId: '40000000-0000-4000-8000-000000000001',
      dataSourceId: '20000000-0000-4000-8000-000000000001',
      workerId: 'worker-1',
      leaseSeconds: 60,
    });
    await repository.listRawRecords('40000000-0000-4000-8000-000000000001', null, 250);

    expect(query.mock.calls[0]?.[0]).toContain('clock_timestamp()');
    expect(query.mock.calls[0]?.[0]).toContain('lease_expires_at');
    expect(query.mock.calls[1]?.[0]).toContain('list_raw_records_for_normalization');
  });

  it('uses one candidate and one persistence query for a page', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new NormalizationRepository({ query } as never);
    const record = {
      countyFips: '06037',
      apn: '123',
      address: {
        normalized: '123 MAIN ST LOS ANGELES CA 90001',
        postalCode: '90001',
        streetNumber: '123',
      },
    };

    await repository.findCandidatesBatch(Array.from({ length: 500 }, () => record as never));
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]).toContain('find_property_resolution_candidates_batch');

    query.mockResolvedValueOnce({
      rows: Array.from({ length: 500 }, (_, record_index) => ({
        record_index,
        property_id: `p${record_index}`,
        outcome: 'new',
      })),
    });
    await repository.persistBatch(
      Array.from({ length: 500 }, () => ({
        record: record as never,
        decision: {
          decision: 'new' as const,
          propertyId: null,
          method: 'none' as const,
          score: 0,
          reasons: ['none'],
        },
      })),
    );
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1]?.[0]).toContain('persist_normalized_property_records');
  });

  it('rejects malformed active profile configuration', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          normalization_profile_id: '10000000-0000-4000-8000-000000000001',
          data_source_id: '20000000-0000-4000-8000-000000000001',
          record_type: 'property',
          profile_version: 1,
          field_mappings: { address: ['unsafe..path'] },
          auto_match_threshold: '0.92',
          review_threshold: '0.75',
        },
      ],
    });
    const repository = new NormalizationRepository({ query } as never);

    await expect(repository.getProfile('source', 'property')).rejects.toMatchObject({
      name: 'ZodError',
    });
  });
});
