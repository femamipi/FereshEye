import { describe, expect, it, vi } from 'vitest';
import { SpatialRepository } from './repository.js';

describe('SpatialRepository run control', () => {
  it('uses only bounded role-checked database functions', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            spatial_enrichment_run_id: 'run-1',
            status: 'running',
            acquired: true,
            lease_generation: '1',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ property_id: 'property-1' }] })
      .mockResolvedValueOnce({ rows: [{ renewed: true }] })
      .mockResolvedValueOnce({
        rows: [
          {
            property_id: 'property-1',
            coordinate_method: 'parcel_centroid',
            canonical_updated: true,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ assigned_count: 1 }] })
      .mockResolvedValueOnce({ rows: [{ assigned_count: 1 }] })
      .mockResolvedValueOnce({ rows: [{ updated_count: 1 }] })
      .mockResolvedValueOnce({
        rows: [
          {
            flood_risks_updated: 1,
            hazard_exposures_updated: 2,
            environmental_risks_updated: 3,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ finished: true }] });
    const repository = new SpatialRepository({ query } as never);

    await repository.startRun({
      ingestionJobId: '40000000-0000-4000-8000-000000000001',
      dataSourceId: '20000000-0000-4000-8000-000000000001',
      workerId: 'worker-1',
      leaseSeconds: 60,
    });
    await repository.listPropertyIds(
      'run-1',
      'worker-1',
      1,
      '40000000-0000-4000-8000-000000000001',
      null,
      250,
    );
    await repository.renewLease('run-1', 'worker-1', 1, 60);
    await expect(
      repository.enrichCoordinates('run-1', 'worker-1', 1, ['property-1']),
    ).resolves.toEqual({
      processed: 1,
      canonicalUpdated: 1,
    });
    await expect(
      repository.assignNeighborhoods('run-1', 'worker-1', 1, ['property-1']),
    ).resolves.toBe(1);
    await expect(
      repository.assignSchools('run-1', 'worker-1', 1, ['property-1'], '2026-07-25'),
    ).resolves.toBe(1);
    await expect(
      repository.calculateCrimeStatistics('run-1', 'worker-1', 1, ['property-1'], '2026-07-25'),
    ).resolves.toBe(1);
    await expect(
      repository.enrichEnvironmentalRisks('run-1', 'worker-1', 1, ['property-1'], '2026-07-25'),
    ).resolves.toEqual({
      floodRisksUpdated: 1,
      hazardExposuresUpdated: 2,
      environmentalRisksUpdated: 3,
    });
    await repository.finishRun(
      'run-1',
      'worker-1',
      1,
      'succeeded',
      {
        propertiesRead: 1,
        coordinatesUpdated: 0,
        neighborhoodsAssigned: 0,
        schoolsAssigned: 0,
        crimeStatisticsUpdated: 0,
        floodRisksUpdated: 0,
        hazardExposuresUpdated: 0,
        environmentalRisksUpdated: 0,
      },
      null,
    );

    expect(query.mock.calls[0]?.[0]).toContain('start_spatial_enrichment_run_v2');
    expect(query.mock.calls[1]?.[0]).toContain('list_properties_for_spatial_enrichment_v2');
    expect(query.mock.calls[2]?.[0]).toContain('renew_spatial_enrichment_lease_v2');
    expect(query.mock.calls[3]?.[0]).toContain('enrich_property_coordinates_batch_fenced');
    expect(query.mock.calls[4]?.[0]).toContain('assign_property_neighborhoods_batch_fenced');
    expect(query.mock.calls[5]?.[0]).toContain('assign_property_schools_batch_fenced');
    expect(query.mock.calls[6]?.[0]).toContain('calculate_property_crime_statistics_batch_fenced');
    expect(query.mock.calls[7]?.[0]).toContain('enrich_property_environmental_risks_batch_fenced');
    expect(query.mock.calls[8]?.[0]).toContain('finish_spatial_enrichment_run_v2');
  });

  it('rejects oversized database result sets', async () => {
    const query = vi
      .fn()
      .mockResolvedValue({ rows: Array.from({ length: 3 }, () => ({ property_id: 'p' })) });
    const repository = new SpatialRepository({ query } as never);
    await expect(repository.listPropertyIds('run', 'worker', 1, 'job', null, 2)).rejects.toThrow(
      /exceeded/,
    );
  });
});
