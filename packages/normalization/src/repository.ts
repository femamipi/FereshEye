import pg from 'pg';
import type {
  MatchDecision,
  NormalizationProfile,
  NormalizedPropertyRecord,
  PropertyCandidate,
  RawRecordForNormalization,
} from './contracts.js';
import { normalizationProfileSchema } from './contracts.js';

const { Pool } = pg;
export type Queryable = Pick<pg.Pool, 'query'>;

interface ProfileRow {
  normalization_profile_id: string;
  data_source_id: string;
  record_type: string;
  profile_version: number;
  field_mappings: Record<string, string[]>;
  auto_match_threshold: string;
  review_threshold: string;
}

interface RawRow {
  raw_record_id: string;
  ingested_at: Date;
  data_source_id: string;
  ingestion_job_id: string;
  source_record_key: string | null;
  source_record_hash: string;
  record_type: string;
  raw_payload: unknown;
  source_observed_at: Date | null;
}

export interface NormalizationRunState {
  runId: string;
  acquired: boolean;
  status: 'running' | 'succeeded';
}

export interface NormalizationCounters {
  recordsRead: number;
  recordsMatched: number;
  recordsCreated: number;
  recordsReview: number;
  recordsFailed: number;
}

export class NormalizationRepository {
  constructor(private readonly database: Queryable) {}

  async startRun(input: {
    ingestionJobId: string;
    dataSourceId: string;
    workerId: string;
    leaseSeconds: number;
  }): Promise<NormalizationRunState> {
    const result = await this.database.query<{
      normalization_run_id: string;
      status: 'running' | 'succeeded';
      acquired: boolean;
    }>(
      `WITH claimed AS (
         INSERT INTO normalization_runs (
           ingestion_job_id, data_source_id, status, worker_id, lease_expires_at
         )
         VALUES ($1, $2, 'running', $3, clock_timestamp() + make_interval(secs => $4))
         ON CONFLICT (ingestion_job_id) DO UPDATE
           SET status = 'running',
               worker_id = EXCLUDED.worker_id,
               lease_expires_at = EXCLUDED.lease_expires_at,
               completed_at = NULL,
               error_summary = NULL
           WHERE normalization_runs.status <> 'succeeded'
             AND (
               normalization_runs.status <> 'running'
               OR normalization_runs.lease_expires_at < clock_timestamp()
             )
         RETURNING normalization_run_id, status, true AS acquired
       )
       SELECT normalization_run_id, status, acquired FROM claimed
       UNION ALL
       SELECT normalization_run_id, status, false
       FROM normalization_runs
       WHERE ingestion_job_id = $1
         AND NOT EXISTS (SELECT 1 FROM claimed)
       LIMIT 1;`,
      [input.ingestionJobId, input.dataSourceId, input.workerId, input.leaseSeconds],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('Normalization run could not be created or resolved');
    }
    return { runId: row.normalization_run_id, acquired: row.acquired, status: row.status };
  }

  async renewLease(runId: string, workerId: string, leaseSeconds: number): Promise<void> {
    const result = await this.database.query(
      `UPDATE normalization_runs
       SET lease_expires_at = clock_timestamp() + make_interval(secs => $3)
       WHERE normalization_run_id = $1 AND worker_id = $2 AND status = 'running';`,
      [runId, workerId, leaseSeconds],
    );
    if (result.rowCount !== 1) {
      throw new Error('Normalization lease was lost');
    }
  }

  async getProfile(dataSourceId: string, recordType: string): Promise<NormalizationProfile | null> {
    const result = await this.database.query<ProfileRow>(
      `SELECT normalization_profile_id, data_source_id, record_type, profile_version,
              field_mappings, auto_match_threshold, review_threshold
       FROM normalization_profiles
       WHERE data_source_id = $1 AND record_type = $2 AND status = 'active'
       LIMIT 1;`,
      [dataSourceId, recordType],
    );
    const row = result.rows[0];
    return row
      ? normalizationProfileSchema.parse({
          profileId: row.normalization_profile_id,
          dataSourceId: row.data_source_id,
          recordType: row.record_type,
          version: row.profile_version,
          fieldMappings: row.field_mappings,
          autoMatchThreshold: Number(row.auto_match_threshold),
          reviewThreshold: Number(row.review_threshold),
        })
      : null;
  }

  async listRawRecords(
    ingestionJobId: string,
    after: { ingestedAt: string; rawRecordId: string } | null,
    limit: number,
  ): Promise<RawRecordForNormalization[]> {
    const result = await this.database.query<RawRow>(
      `SELECT *
       FROM list_raw_records_for_normalization($1, $2::timestamptz, $3::uuid, $4);`,
      [ingestionJobId, after?.ingestedAt ?? null, after?.rawRecordId ?? null, limit],
    );
    if (result.rows.length > Math.min(Math.max(limit, 1), 1000)) {
      throw new Error('Normalization raw-record reader exceeded its requested bound');
    }
    return result.rows.map((row) => ({
      rawRecordId: row.raw_record_id,
      rawRecordIngestedAt: row.ingested_at.toISOString(),
      dataSourceId: row.data_source_id,
      ingestionJobId: row.ingestion_job_id,
      sourceRecordKey: row.source_record_key,
      sourceRecordHash: row.source_record_hash,
      recordType: row.record_type,
      payload: row.raw_payload,
      observedAt: (row.source_observed_at ?? row.ingested_at).toISOString(),
    }));
  }

  async findCandidates(record: NormalizedPropertyRecord, limit = 25): Promise<PropertyCandidate[]> {
    const result = await this.database.query<{
      property_id: string;
      county_fips: string;
      apn: string | null;
      normalized_address: string;
      street_number: string | null;
      postal_code: string | null;
    }>(`SELECT * FROM find_property_resolution_candidates($1, $2, $3, $4, $5, $6);`, [
      record.countyFips,
      record.apn,
      record.address.normalized,
      record.address.postalCode,
      record.address.streetNumber,
      limit,
    ]);
    return result.rows.map((row) => ({
      propertyId: row.property_id,
      countyFips: row.county_fips,
      apn: row.apn,
      normalizedAddress: row.normalized_address,
      streetNumber: row.street_number,
      postalCode: row.postal_code,
    }));
  }

  async findCandidatesBatch(
    records: NormalizedPropertyRecord[],
    limit = 25,
  ): Promise<PropertyCandidate[][]> {
    if (records.length > 1000) {
      throw new RangeError('Normalization candidate batch cannot exceed 1000 records');
    }
    const result = await this.database.query<{
      record_index: number;
      property_id: string;
      county_fips: string;
      apn: string | null;
      normalized_address: string;
      street_number: string | null;
      postal_code: string | null;
    }>(`SELECT * FROM find_property_resolution_candidates_batch($1::jsonb, $2);`, [
      JSON.stringify(records),
      limit,
    ]);
    const candidates = records.map(() => [] as PropertyCandidate[]);
    for (const row of result.rows) {
      const bucket = candidates[row.record_index];
      if (!bucket) throw new Error('Candidate batch returned an invalid record index');
      bucket.push({
        propertyId: row.property_id,
        countyFips: row.county_fips,
        apn: row.apn,
        normalizedAddress: row.normalized_address,
        streetNumber: row.street_number,
        postalCode: row.postal_code,
      });
    }
    return candidates;
  }

  async persist(
    record: NormalizedPropertyRecord,
    decision: MatchDecision,
  ): Promise<{ propertyId: string | null; outcome: MatchDecision['decision'] }> {
    const result = await this.database.query<{ property_id: string | null; outcome: string }>(
      `SELECT * FROM persist_normalized_property_record($1::jsonb, $2::jsonb);`,
      [JSON.stringify(record), JSON.stringify(decision)],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('Normalized record persistence returned no outcome');
    }
    return {
      propertyId: row.property_id,
      outcome: row.outcome as MatchDecision['decision'],
    };
  }

  async persistBatch(
    items: { record: NormalizedPropertyRecord; decision: MatchDecision }[],
  ): Promise<{ propertyId: string | null; outcome: MatchDecision['decision'] }[]> {
    if (items.length > 1000) {
      throw new RangeError('Normalization persistence batch cannot exceed 1000 records');
    }
    const result = await this.database.query<{
      record_index: number;
      property_id: string | null;
      outcome: MatchDecision['decision'];
    }>(`SELECT * FROM persist_normalized_property_records($1::jsonb);`, [JSON.stringify(items)]);
    if (result.rows.length !== items.length) {
      throw new Error('Normalized persistence batch returned an incomplete outcome set');
    }
    return result.rows
      .sort((left, right) => left.record_index - right.record_index)
      .map((row, index) => {
        if (row.record_index !== index) {
          throw new Error('Normalized persistence batch returned an invalid record index');
        }
        return { propertyId: row.property_id, outcome: row.outcome };
      });
  }

  async markRawFailed(raw: RawRecordForNormalization, errorType: string): Promise<void> {
    const safeType = /^[A-Za-z][A-Za-z0-9_.:-]{0,99}$/.test(errorType)
      ? errorType
      : 'UnknownNormalizationError';
    const result = await this.database.query<{ marked: boolean }>(
      `SELECT mark_raw_record_normalization_failed($1, $2, $3) AS marked;`,
      [raw.rawRecordId, raw.rawRecordIngestedAt, safeType],
    );
    if (!result.rows[0]?.marked) {
      throw new Error('Raw normalization failure could not be recorded');
    }
  }

  async markRawFailedBatch(
    failures: { raw: RawRecordForNormalization; errorType: string }[],
  ): Promise<void> {
    if (failures.length > 1000) {
      throw new RangeError('Normalization failure batch cannot exceed 1000 records');
    }
    const payload = failures.map(({ raw, errorType }) => ({
      rawRecordId: raw.rawRecordId,
      rawRecordIngestedAt: raw.rawRecordIngestedAt,
      errorType: /^[A-Za-z][A-Za-z0-9_.:-]{0,99}$/.test(errorType)
        ? errorType
        : 'UnknownNormalizationError',
    }));
    const result = await this.database.query<{ affected: number }>(
      `SELECT mark_raw_records_normalization_failed($1::jsonb) AS affected;`,
      [JSON.stringify(payload)],
    );
    if (result.rows[0]?.affected !== failures.length) {
      throw new Error('Raw normalization failure batch was not fully recorded');
    }
  }

  async finishRun(
    runId: string,
    workerId: string,
    counters: NormalizationCounters,
    status: 'succeeded' | 'partial' | 'failed',
    errorType: string | null = null,
  ): Promise<void> {
    const result = await this.database.query(
      `UPDATE normalization_runs
       SET status = $3,
           records_read = $4,
           records_matched = $5,
           records_created = $6,
           records_review = $7,
           records_failed = $8,
           completed_at = clock_timestamp(),
           error_summary = CASE
             WHEN $9::text IS NULL THEN NULL
             ELSE jsonb_build_object('type', $9::text)
           END
       WHERE normalization_run_id = $1 AND worker_id = $2 AND status = 'running';`,
      [
        runId,
        workerId,
        status,
        counters.recordsRead,
        counters.recordsMatched,
        counters.recordsCreated,
        counters.recordsReview,
        counters.recordsFailed,
        errorType,
      ],
    );
    if (result.rowCount !== 1) {
      throw new Error('Normalization run could not be finalized');
    }
  }
}

export function createNormalizationPool(connectionString: string): pg.Pool {
  return new Pool({ connectionString });
}
