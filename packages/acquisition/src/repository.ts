import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import {
  type AcquisitionCheckpoint,
  type JsonValue,
  type SourceLicense,
  type SourceRecord,
} from './contracts.js';
import { hashSourceRecord } from './hashing.js';
import { parseSourceAcquisitionConfig, type SourceAcquisitionConfig } from './source-config.js';

export type IngestionJobStatus = 'succeeded' | 'partial' | 'failed' | 'cancelled';

export interface ApprovedSource {
  dataSourceId: string;
  sourceName: string;
  sourceType: string;
  license: SourceLicense;
  config: SourceAcquisitionConfig;
}

export interface IngestionJobCompletion {
  status: IngestionJobStatus;
  recordsRead: number;
  recordsInserted: number;
  recordsUpdated: number;
  recordsDuplicate: number;
  recordsFailed: number;
  sourceSnapshotUri: string | null;
  errorSummary: JsonValue | null;
}

export interface PersistPageResult {
  inserted: number;
  duplicates: number;
  checkpointVersion: number;
}

export class SourceNotApprovedError extends Error {
  constructor(dataSourceId: string) {
    super(`Data source ${dataSourceId} is not enabled and approved for acquisition`);
    this.name = 'SourceNotApprovedError';
  }
}

export class CheckpointConflictError extends Error {
  constructor(dataSourceId: string, streamName: string) {
    super(`Checkpoint changed concurrently for ${dataSourceId}/${streamName}`);
    this.name = 'CheckpointConflictError';
  }
}

interface ApprovedSourceRow extends QueryResultRow {
  data_source_id: string;
  source_name: string;
  source_type: string;
  license_type: string;
  redistribution_allowed: boolean;
  commercial_use_allowed: boolean;
  connector_type: SourceAcquisitionConfig['connectorType'];
  base_url: string;
  configuration: Record<string, JsonValue>;
  credential_secret_ref: string | null;
  approval_status: SourceAcquisitionConfig['approvalStatus'];
  approved_by: string | null;
  approved_at: Date | string | null;
  enabled: boolean;
  rate_limit_per_minute: number;
  request_timeout_ms: number;
  max_response_bytes: number;
  max_pages_per_run: number;
  max_records_per_run: number;
}

interface CheckpointRow extends QueryResultRow {
  stream_name: string;
  cursor: JsonValue;
  version: string | number;
}

interface BatchPersistRow extends QueryResultRow {
  inserted: string | number;
}

type AcquisitionPool = Pick<Pool, 'connect' | 'query'>;
type QueryExecutor = Pick<PoolClient, 'query'> | Pick<Pool, 'query'>;

export class AcquisitionRepository {
  constructor(private readonly pool: AcquisitionPool) {}

  async getApprovedSource(dataSourceId: string): Promise<ApprovedSource> {
    const result = await this.query<ApprovedSourceRow>(
      `SELECT ds.data_source_id,
              ds.source_name,
              ds.source_type,
              ds.license_type,
              ds.redistribution_allowed,
              ds.commercial_use_allowed,
              config.connector_type,
              config.base_url,
              config.configuration,
              config.credential_secret_ref,
              config.approval_status,
              config.approved_by,
              config.approved_at,
              config.enabled,
              config.rate_limit_per_minute,
              config.request_timeout_ms,
              config.max_response_bytes,
              config.max_pages_per_run,
              config.max_records_per_run
       FROM data_sources ds
       JOIN source_acquisition_configs config
         ON config.data_source_id = ds.data_source_id
       WHERE ds.data_source_id = $1
         AND ds.status = 'active'
         AND ds.commercial_use_allowed
         AND config.approval_status = 'approved'
         AND config.enabled;`,
      [dataSourceId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new SourceNotApprovedError(dataSourceId);
    }

    const approvedAt =
      row.approved_at instanceof Date ? row.approved_at.toISOString() : row.approved_at;
    return {
      dataSourceId: row.data_source_id,
      sourceName: row.source_name,
      sourceType: row.source_type,
      license: {
        type: row.license_type,
        redistributionAllowed: row.redistribution_allowed,
        commercialUseAllowed: row.commercial_use_allowed,
      },
      config: parseSourceAcquisitionConfig({
        dataSourceId: row.data_source_id,
        connectorType: row.connector_type,
        baseUrl: row.base_url,
        configuration: row.configuration,
        credentialSecretRef: row.credential_secret_ref,
        approvalStatus: row.approval_status,
        approvedBy: row.approved_by,
        approvedAt,
        enabled: row.enabled,
        rateLimitPerMinute: row.rate_limit_per_minute,
        requestTimeoutMs: row.request_timeout_ms,
        maxResponseBytes: row.max_response_bytes,
        maxPagesPerRun: row.max_pages_per_run,
        maxRecordsPerRun: row.max_records_per_run,
      }),
    };
  }

  async startJob(
    dataSourceId: string,
    jobType = 'incremental',
    orchestrationJobId: string | null = null,
    orchestrationJobAttemptId: string | null = null,
  ): Promise<string> {
    const ingestionJobId = randomUUID();
    await this.query(
      `INSERT INTO ingestion_jobs (
         ingestion_job_id, data_source_id, job_type, status, started_at,
         orchestration_job_id, orchestration_job_attempt_id
       )
       VALUES ($1, $2, $3, 'running', clock_timestamp(), $4, $5);`,
      [ingestionJobId, dataSourceId, jobType, orchestrationJobId, orchestrationJobAttemptId],
    );
    return ingestionJobId;
  }

  async getCheckpoint(
    dataSourceId: string,
    streamName: string,
  ): Promise<AcquisitionCheckpoint | null> {
    const result = await this.query<CheckpointRow>(
      `SELECT stream_name, cursor, version
       FROM source_acquisition_checkpoints
       WHERE data_source_id = $1 AND stream_name = $2;`,
      [dataSourceId, streamName],
    );
    const row = result.rows[0];
    return row
      ? {
          streamName: row.stream_name,
          cursor: row.cursor,
          version: Number(row.version),
        }
      : null;
  }

  async saveCheckpoint(input: {
    dataSourceId: string;
    streamName: string;
    cursor: JsonValue;
    expectedVersion: number;
    ingestionJobId: string;
    lastRecordObservedAt: string | null;
  }): Promise<number> {
    return this.saveCheckpointWithExecutor(this.pool, input);
  }

  async persistPage(input: {
    dataSourceId: string;
    ingestionJobId: string;
    streamName: string;
    records: SourceRecord[];
    nextCursor: JsonValue;
    expectedCheckpointVersion: number;
  }): Promise<PersistPageResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN;');
      const ingestedAt = new Date().toISOString();
      const batchedRecords = buildBatchedRecords(input.records, ingestedAt);
      const persisted = await client.query<BatchPersistRow>(
        `WITH incoming AS (
           SELECT *
           FROM jsonb_to_recordset($3::jsonb) AS record (
             raw_record_id uuid,
             source_record_hash text,
             source_record_key text,
             record_type text,
             raw_payload jsonb,
             file_uri text,
             ingested_at timestamptz,
             source_observed_at timestamptz,
             source_metadata jsonb,
             license_snapshot jsonb,
             occurrence_count bigint
           )
         ),
         claimed AS (
           INSERT INTO source_record_deduplication (
             data_source_id, source_record_hash, raw_record_id, raw_record_ingested_at,
             source_record_key, first_ingested_at, last_seen_at, seen_count
           )
           SELECT $1, source_record_hash, raw_record_id, ingested_at,
                  source_record_key, ingested_at, ingested_at, occurrence_count
           FROM incoming
           ON CONFLICT (data_source_id, source_record_hash) DO NOTHING
           RETURNING source_record_hash
         ),
         observed_again AS (
           UPDATE source_record_deduplication dedupe
           SET last_seen_at = GREATEST(dedupe.last_seen_at, incoming.ingested_at),
               seen_count = dedupe.seen_count + incoming.occurrence_count,
               source_record_key = COALESCE(dedupe.source_record_key, incoming.source_record_key)
           FROM incoming
           WHERE dedupe.data_source_id = $1
             AND dedupe.source_record_hash = incoming.source_record_hash
             AND NOT EXISTS (
               SELECT 1
               FROM claimed
               WHERE claimed.source_record_hash = incoming.source_record_hash
             )
           RETURNING dedupe.source_record_hash
         ),
         inserted_raw AS (
           INSERT INTO raw_source_records (
             raw_record_id, data_source_id, ingestion_job_id, source_record_key,
             source_record_hash, record_type, raw_payload, file_uri, ingested_at,
             processing_status, source_observed_at, source_metadata, license_snapshot
           )
           SELECT incoming.raw_record_id, $1, $2, incoming.source_record_key,
                  incoming.source_record_hash, incoming.record_type, incoming.raw_payload,
                  incoming.file_uri, incoming.ingested_at, 'pending',
                  incoming.source_observed_at, incoming.source_metadata,
                  incoming.license_snapshot
           FROM incoming
           JOIN claimed USING (source_record_hash)
         )
         SELECT count(*)::bigint AS inserted
         FROM claimed;`,
        [input.dataSourceId, input.ingestionJobId, JSON.stringify(batchedRecords)],
      );
      const inserted = Number(persisted.rows[0]?.inserted ?? 0);
      const duplicates = input.records.length - inserted;

      const lastRecordObservedAt = input.records.reduce<string | null>(
        (latest, record) =>
          latest === null || record.observedAt > latest ? record.observedAt : latest,
        null,
      );
      const checkpointVersion = await this.saveCheckpointWithExecutor(client, {
        dataSourceId: input.dataSourceId,
        streamName: input.streamName,
        cursor: input.nextCursor,
        expectedVersion: input.expectedCheckpointVersion,
        ingestionJobId: input.ingestionJobId,
        lastRecordObservedAt,
      });
      await client.query('COMMIT;');
      return { inserted, duplicates, checkpointVersion };
    } catch (error) {
      await client.query('ROLLBACK;');
      throw error;
    } finally {
      client.release();
    }
  }

  private async saveCheckpointWithExecutor(
    executor: QueryExecutor,
    input: {
      dataSourceId: string;
      streamName: string;
      cursor: JsonValue;
      expectedVersion: number;
      ingestionJobId: string;
      lastRecordObservedAt: string | null;
    },
  ): Promise<number> {
    const nextVersion = input.expectedVersion + 1;
    let result: QueryResult;
    if (input.expectedVersion === 0) {
      result = await executor.query(
        `INSERT INTO source_acquisition_checkpoints (
           data_source_id, stream_name, cursor, version, last_ingestion_job_id,
           last_record_observed_at, created_at, updated_at
         )
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, clock_timestamp(), clock_timestamp())
         ON CONFLICT (data_source_id, stream_name) DO NOTHING;`,
        [
          input.dataSourceId,
          input.streamName,
          JSON.stringify(input.cursor),
          nextVersion,
          input.ingestionJobId,
          input.lastRecordObservedAt,
        ],
      );
    } else {
      result = await executor.query(
        `UPDATE source_acquisition_checkpoints
         SET cursor = $3::jsonb,
             version = $4,
             last_ingestion_job_id = $5,
             last_record_observed_at = $6,
             updated_at = clock_timestamp()
         WHERE data_source_id = $1
           AND stream_name = $2
           AND version = $7;`,
        [
          input.dataSourceId,
          input.streamName,
          JSON.stringify(input.cursor),
          nextVersion,
          input.ingestionJobId,
          input.lastRecordObservedAt,
          input.expectedVersion,
        ],
      );
    }
    if (result.rowCount !== 1) {
      throw new CheckpointConflictError(input.dataSourceId, input.streamName);
    }
    return nextVersion;
  }

  async finishJob(ingestionJobId: string, completion: IngestionJobCompletion): Promise<void> {
    const result = await this.query(
      `UPDATE ingestion_jobs
       SET status = $2,
           completed_at = clock_timestamp(),
           records_read = $3,
           records_inserted = $4,
           records_updated = $5,
           records_duplicate = $6,
           records_failed = $7,
           error_summary = $8::jsonb,
           source_snapshot_uri = $9
       WHERE ingestion_job_id = $1
         AND status = 'running';`,
      [
        ingestionJobId,
        completion.status,
        completion.recordsRead,
        completion.recordsInserted,
        completion.recordsUpdated,
        completion.recordsDuplicate,
        completion.recordsFailed,
        completion.errorSummary === null ? null : JSON.stringify(completion.errorSummary),
        completion.sourceSnapshotUri,
      ],
    );
    if (result.rowCount !== 1) {
      throw new Error(`Running ingestion job ${ingestionJobId} was not found`);
    }
  }

  private query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<Row>> {
    return this.pool.query<Row>(text, values);
  }
}

interface BatchedSourceRecord {
  raw_record_id: string;
  source_record_hash: string;
  source_record_key: string | null;
  record_type: string;
  raw_payload: JsonValue;
  file_uri: string | null;
  ingested_at: string;
  source_observed_at: string;
  source_metadata: Record<string, JsonValue>;
  license_snapshot: SourceLicense;
  occurrence_count: number;
}

function buildBatchedRecords(records: SourceRecord[], ingestedAt: string): BatchedSourceRecord[] {
  const recordsByHash = new Map<string, BatchedSourceRecord>();
  for (const record of records) {
    const sourceRecordHash = hashSourceRecord(record);
    const existing = recordsByHash.get(sourceRecordHash);
    if (existing) {
      existing.occurrence_count += 1;
      continue;
    }
    recordsByHash.set(sourceRecordHash, {
      raw_record_id: randomUUID(),
      source_record_hash: sourceRecordHash,
      source_record_key: record.sourceRecordKey,
      record_type: record.recordType,
      raw_payload: record.payload,
      file_uri: record.sourceUri,
      ingested_at: ingestedAt,
      source_observed_at: record.observedAt,
      source_metadata: record.metadata,
      license_snapshot: record.license,
      occurrence_count: 1,
    });
  }
  return [...recordsByHash.values()];
}
