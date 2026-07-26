import pg from 'pg';
import { spatialEnrichmentCountersSchema, type SpatialEnrichmentCounters } from './contracts.js';

const { Pool } = pg;
export type Queryable = Pick<pg.Pool, 'query'>;

export interface SpatialRunState {
  runId: string;
  status: 'running' | 'succeeded';
  acquired: boolean;
  leaseGeneration: number;
}

export interface EnvironmentalRiskCounts {
  floodRisksUpdated: number;
  hazardExposuresUpdated: number;
  environmentalRisksUpdated: number;
}

export class SpatialRepository {
  public constructor(private readonly database: Queryable) {}

  public async startRun(input: {
    ingestionJobId: string;
    dataSourceId: string;
    workerId: string;
    leaseSeconds: number;
  }): Promise<SpatialRunState> {
    const result = await this.database.query<{
      spatial_enrichment_run_id: string;
      status: 'running' | 'succeeded';
      acquired: boolean;
      lease_generation: string;
    }>(`SELECT * FROM start_spatial_enrichment_run_v2($1, $2, $3, $4);`, [
      input.ingestionJobId,
      input.dataSourceId,
      input.workerId,
      input.leaseSeconds,
    ]);
    const row = result.rows[0];
    if (!row) throw new Error('Spatial enrichment run could not be resolved');
    return {
      runId: row.spatial_enrichment_run_id,
      status: row.status,
      acquired: row.acquired,
      leaseGeneration: Number(row.lease_generation),
    };
  }

  public async renewLease(
    runId: string,
    workerId: string,
    leaseGeneration: number,
    leaseSeconds: number,
  ): Promise<void> {
    const result = await this.database.query<{ renewed: boolean }>(
      `SELECT renew_spatial_enrichment_lease_v2($1, $2, $3, $4) AS renewed;`,
      [runId, workerId, leaseGeneration, leaseSeconds],
    );
    if (!result.rows[0]?.renewed) throw new Error('Spatial enrichment lease was lost');
  }

  public async listPropertyIds(
    runId: string,
    workerId: string,
    leaseGeneration: number,
    ingestionJobId: string,
    afterPropertyId: string | null,
    limit: number,
  ): Promise<string[]> {
    const result = await this.database.query<{ property_id: string }>(
      `SELECT * FROM list_properties_for_spatial_enrichment_v2($1, $2, $3, $4, $5, $6);`,
      [runId, workerId, leaseGeneration, ingestionJobId, afterPropertyId, limit],
    );
    if (result.rows.length > Math.min(Math.max(limit, 1), 1_000)) {
      throw new Error('Spatial property reader exceeded its requested bound');
    }
    return result.rows.map((row) => row.property_id);
  }

  public async enrichCoordinates(
    runId: string,
    workerId: string,
    leaseGeneration: number,
    propertyIds: string[],
  ): Promise<{ processed: number; canonicalUpdated: number }> {
    if (propertyIds.length > 1_000) {
      throw new RangeError('Coordinate enrichment batch cannot exceed 1000 properties');
    }
    const result = await this.database.query<{
      property_id: string;
      coordinate_method: string;
      canonical_updated: boolean;
    }>(`SELECT * FROM enrich_property_coordinates_batch_fenced($1, $2, $3, $4::jsonb);`, [
      runId,
      workerId,
      leaseGeneration,
      JSON.stringify(propertyIds),
    ]);
    return {
      processed: result.rows.length,
      canonicalUpdated: result.rows.filter((row) => row.canonical_updated).length,
    };
  }

  public async assignNeighborhoods(
    runId: string,
    workerId: string,
    leaseGeneration: number,
    propertyIds: string[],
  ): Promise<number> {
    if (propertyIds.length > 1_000) {
      throw new RangeError('Neighborhood assignment batch cannot exceed 1000 properties');
    }
    const result = await this.database.query<{ assigned_count: number }>(
      `SELECT assign_property_neighborhoods_batch_fenced(
         $1, $2, $3, $4::jsonb
       ) AS assigned_count;`,
      [runId, workerId, leaseGeneration, JSON.stringify(propertyIds)],
    );
    return result.rows[0]?.assigned_count ?? 0;
  }

  public async assignSchools(
    runId: string,
    workerId: string,
    leaseGeneration: number,
    propertyIds: string[],
    asOfDate: string,
  ): Promise<number> {
    if (propertyIds.length > 1_000) {
      throw new RangeError('School assignment batch cannot exceed 1000 properties');
    }
    const result = await this.database.query<{ assigned_count: number }>(
      `SELECT assign_property_schools_batch_fenced(
         $1, $2, $3, $4::jsonb, $5::date
       ) AS assigned_count;`,
      [runId, workerId, leaseGeneration, JSON.stringify(propertyIds), asOfDate],
    );
    return result.rows[0]?.assigned_count ?? 0;
  }

  public async calculateCrimeStatistics(
    runId: string,
    workerId: string,
    leaseGeneration: number,
    propertyIds: string[],
    periodEnd: string,
  ): Promise<number> {
    if (propertyIds.length > 1_000) {
      throw new RangeError('Crime statistics batch cannot exceed 1000 properties');
    }
    const result = await this.database.query<{ updated_count: number }>(
      `SELECT calculate_property_crime_statistics_batch_fenced(
         $1, $2, $3, $4::jsonb, $5::date
       ) AS updated_count;`,
      [runId, workerId, leaseGeneration, JSON.stringify(propertyIds), periodEnd],
    );
    return result.rows[0]?.updated_count ?? 0;
  }

  public async enrichEnvironmentalRisks(
    runId: string,
    workerId: string,
    leaseGeneration: number,
    propertyIds: string[],
    asOfDate: string,
  ): Promise<EnvironmentalRiskCounts> {
    if (propertyIds.length > 1_000) {
      throw new RangeError('Environmental risk batch cannot exceed 1000 properties');
    }
    const result = await this.database.query<{
      flood_risks_updated: number;
      hazard_exposures_updated: number;
      environmental_risks_updated: number;
    }>(
      `SELECT * FROM enrich_property_environmental_risks_batch_fenced(
         $1, $2, $3, $4::jsonb, $5::date
       );`,
      [runId, workerId, leaseGeneration, JSON.stringify(propertyIds), asOfDate],
    );
    const row = result.rows[0];
    return {
      floodRisksUpdated: row?.flood_risks_updated ?? 0,
      hazardExposuresUpdated: row?.hazard_exposures_updated ?? 0,
      environmentalRisksUpdated: row?.environmental_risks_updated ?? 0,
    };
  }

  public async finishRun(
    runId: string,
    workerId: string,
    leaseGeneration: number,
    status: 'succeeded' | 'partial' | 'failed',
    counters: SpatialEnrichmentCounters,
    errorType: string | null = null,
  ): Promise<void> {
    const safeCounters = spatialEnrichmentCountersSchema.parse(counters);
    const safeError =
      errorType === null || /^[A-Za-z][A-Za-z0-9_.:-]{0,99}$/.test(errorType)
        ? errorType
        : 'UnknownSpatialEnrichmentError';
    const result = await this.database.query<{ finished: boolean }>(
      `SELECT finish_spatial_enrichment_run_v2(
         $1, $2, $3, $4, $5::jsonb, $6
       ) AS finished;`,
      [runId, workerId, leaseGeneration, status, JSON.stringify(safeCounters), safeError],
    );
    if (!result.rows[0]?.finished) throw new Error('Spatial enrichment run could not be finalized');
  }
}

export function createSpatialPool(connectionString: string): pg.Pool {
  return new Pool({ connectionString });
}
