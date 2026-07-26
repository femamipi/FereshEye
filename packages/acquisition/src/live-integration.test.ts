import crypto from 'node:crypto';
import pg, { type Client as PgClient, type Pool as PgPool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertSafeIngestionDatabaseRole } from './database-role.js';
import { parseSourceRecord, type SourceConnector } from './contracts.js';
import { AcquisitionRepository } from './repository.js';
import { PostgresSourceRateLimitCoordinator } from './rate-limit.js';
import { AcquisitionRunner } from './runner.js';

const { Client, Pool } = pg;
const liveDatabaseUrl = process.env.DATABASE_URL;
const shouldRun = process.env.RUN_DB_INTEGRATION === '1' && Boolean(liveDatabaseUrl);
const describeLive = shouldRun ? describe : describe.skip;
const runtimeLogin = 'eagleeye_acquisition_live';
const runtimePassword = 'eagleeye-acquisition-live-password';
const dataSourceId = crypto.randomUUID();
const streamName = `live.${crypto.randomUUID()}`;
const sourceRecordKey = `parcel-${crypto.randomUUID()}`;

let adminClient: PgClient | undefined;
let runtimePool: PgPool | undefined;

afterAll(async () => {
  await runtimePool?.end();
  if (adminClient) {
    await adminClient.query('DELETE FROM raw_source_records WHERE data_source_id = $1;', [
      dataSourceId,
    ]);
    await adminClient.query('DELETE FROM source_record_deduplication WHERE data_source_id = $1;', [
      dataSourceId,
    ]);
    await adminClient.query(
      'DELETE FROM source_acquisition_checkpoints WHERE data_source_id = $1;',
      [dataSourceId],
    );
    await adminClient.query('DELETE FROM ingestion_jobs WHERE data_source_id = $1;', [
      dataSourceId,
    ]);
    await adminClient.query('DELETE FROM source_acquisition_configs WHERE data_source_id = $1;', [
      dataSourceId,
    ]);
    await adminClient.query('DELETE FROM data_sources WHERE data_source_id = $1;', [dataSourceId]);
    await adminClient.query(`DROP ROLE IF EXISTS ${runtimeLogin};`);
    await adminClient.end();
  }
});

describeLive('live acquisition pipeline', () => {
  beforeAll(async () => {
    adminClient = new Client({ connectionString: liveDatabaseUrl });
    await adminClient.connect();
    const schema = await adminClient.query(
      `SELECT to_regclass('source_acquisition_configs') AS configs,
              to_regclass('source_acquisition_checkpoints') AS checkpoints,
              to_regclass('source_record_deduplication') AS dedupe;`,
    );
    if (!schema.rows[0]?.configs || !schema.rows[0]?.checkpoints || !schema.rows[0]?.dedupe) {
      throw new Error('Apply all database migrations before the acquisition live suite');
    }

    await adminClient.query(
      `INSERT INTO data_sources (
         data_source_id, source_name, source_type, access_method, license_type,
         redistribution_allowed, commercial_use_allowed, status
       )
       VALUES ($1, 'Synthetic Acquisition Live Source', 'tax_assessor', 'arcgis',
               'public_record_review_required', false, true, 'active');`,
      [dataSourceId],
    );
    await adminClient.query(
      `INSERT INTO source_acquisition_configs (
         data_source_id, connector_type, base_url, configuration, approval_status,
         approved_by, approved_at, enabled, rate_limit_per_minute, request_timeout_ms,
         max_response_bytes, max_pages_per_run, max_records_per_run
       )
       VALUES ($1, 'arcgis_feature_service', 'https://example.invalid/layer/',
               $2::jsonb, 'approved', 'live-test', clock_timestamp(), true,
               60, 1000, 100000, 10, 100);`,
      [
        dataSourceId,
        JSON.stringify({
          recordType: 'assessor.parcel',
          sourceKeyField: 'PARCEL_ID',
          orderByFields: ['PARCEL_ID ASC'],
        }),
      ],
    );
    await adminClient.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${runtimeLogin}') THEN
          CREATE ROLE ${runtimeLogin} LOGIN INHERIT
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
            PASSWORD '${runtimePassword}';
        END IF;
      END;
      $$;
      ALTER ROLE ${runtimeLogin} WITH LOGIN INHERIT
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
        PASSWORD '${runtimePassword}';
      GRANT eagleeye_ingestion TO ${runtimeLogin};
    `);

    const runtimeUrl = new URL(liveDatabaseUrl as string);
    runtimeUrl.username = runtimeLogin;
    runtimeUrl.password = runtimePassword;
    runtimePool = new Pool({
      connectionString: runtimeUrl.toString(),
      max: 2,
      application_name: 'eagleeye-acquisition-live-test',
    });
  });

  it('runs twice with immutable raw storage and cross-run deduplication', async () => {
    if (!runtimePool || !adminClient) {
      throw new Error('Live acquisition test was not initialized');
    }
    await expect(assertSafeIngestionDatabaseRole(runtimePool)).resolves.toEqual({
      roleName: runtimeLogin,
    });

    const record = parseSourceRecord({
      sourceRecordKey,
      recordType: 'assessor.parcel',
      payload: { parcel_id: sourceRecordKey, assessed_value: 150000 },
      sourceUri: 'https://example.invalid/layer/query?offset=0',
      observedAt: '2026-07-24T12:00:00Z',
      license: {
        type: 'public_record_review_required',
        redistributionAllowed: false,
        commercialUseAllowed: true,
      },
      metadata: { synthetic: true },
    });
    const connector: SourceConnector = {
      connectorType: 'arcgis_feature_service',
      async *read() {
        yield {
          records: [record],
          nextCursor: null,
          sourceSnapshotUri: record.sourceUri,
        };
      },
    };
    const repository = new AcquisitionRepository(runtimePool);
    const runner = new AcquisitionRunner(repository, () => connector);

    await expect(
      runner.run({ dataSourceId, streamName, jobType: 'live_first' }),
    ).resolves.toMatchObject({ recordsInserted: 1, duplicateRecords: 0 });
    await expect(
      runner.run({ dataSourceId, streamName, jobType: 'live_second' }),
    ).resolves.toMatchObject({ recordsInserted: 0, duplicateRecords: 1 });

    const state = await adminClient.query(
      `SELECT
         (SELECT count(*)::int FROM raw_source_records WHERE data_source_id = $1) AS raw_count,
         (SELECT seen_count::int FROM source_record_deduplication
          WHERE data_source_id = $1) AS seen_count,
         (SELECT version::int FROM source_acquisition_checkpoints
          WHERE data_source_id = $1 AND stream_name = $2) AS checkpoint_version,
         (SELECT count(*)::int FROM ingestion_jobs
          WHERE data_source_id = $1 AND status = 'succeeded') AS succeeded_jobs;`,
      [dataSourceId, streamName],
    );
    expect(state.rows[0]).toEqual({
      raw_count: 1,
      seen_count: 2,
      checkpoint_version: 2,
      succeeded_jobs: 2,
    });
    const provenance = await adminClient.query(
      `SELECT source_observed_at, source_metadata, license_snapshot
       FROM raw_source_records
       WHERE data_source_id = $1 AND source_record_key = $2;`,
      [dataSourceId, sourceRecordKey],
    );
    expect(provenance.rows[0]).toMatchObject({
      source_metadata: { synthetic: true },
      license_snapshot: {
        type: 'public_record_review_required',
        redistributionAllowed: false,
        commercialUseAllowed: true,
      },
    });
    expect(new Date(provenance.rows[0]?.source_observed_at).toISOString()).toBe(
      '2026-07-24T12:00:00.000Z',
    );
    await expect(
      adminClient.query(
        `UPDATE source_acquisition_configs
         SET configuration = '{"nested":{"api_key":"plaintext"}}'::jsonb
         WHERE data_source_id = $1;`,
        [dataSourceId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      adminClient.query(
        `UPDATE source_acquisition_configs
         SET base_url = 'https://example.invalid/layer/?token=plaintext'
         WHERE data_source_id = $1;`,
        [dataSourceId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      runtimePool.query(
        `UPDATE source_record_deduplication
         SET raw_record_id = gen_random_uuid()
         WHERE data_source_id = $1;`,
        [dataSourceId],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtimePool.query(
        `INSERT INTO source_acquisition_rate_limits (data_source_id, next_request_at)
         VALUES ($1, clock_timestamp())
         ON CONFLICT (data_source_id) DO UPDATE
         SET next_request_at = EXCLUDED.next_request_at;`,
        [dataSourceId],
      ),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      runtimePool.query(
        `UPDATE raw_source_records SET processing_status = 'processed'
         WHERE data_source_id = $1;`,
        [dataSourceId],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      adminClient.query(
        `UPDATE raw_source_records
         SET processing_status = 'processed', processed_at = clock_timestamp()
         WHERE data_source_id = $1;`,
        [dataSourceId],
      ),
    ).resolves.toMatchObject({ rowCount: 1 });
    await expect(
      adminClient.query(
        `UPDATE raw_source_records SET raw_payload = '{"tampered":true}'::jsonb
         WHERE data_source_id = $1;`,
        [dataSourceId],
      ),
    ).rejects.toMatchObject({ message: expect.stringContaining('immutable') });
  });

  it('serializes distributed rate slots and rolls back a concurrent checkpoint loser', async () => {
    if (!runtimePool || !adminClient) {
      throw new Error('Live acquisition test was not initialized');
    }
    const waits: number[] = [];
    const coordinator = new PostgresSourceRateLimitCoordinator(
      runtimePool,
      async (milliseconds) => {
        waits.push(milliseconds);
      },
    );
    await Promise.all([
      coordinator.forSource(dataSourceId, 60).wait(new AbortController().signal),
      coordinator.forSource(dataSourceId, 60).wait(new AbortController().signal),
    ]);
    expect(waits.some((wait) => wait > 500)).toBe(true);

    const repository = new AcquisitionRepository(runtimePool);
    const concurrentKey = `concurrent-${crypto.randomUUID()}`;
    const concurrentRecord = parseSourceRecord({
      sourceRecordKey: concurrentKey,
      recordType: 'assessor.parcel',
      payload: { parcel_id: concurrentKey },
      sourceUri: 'https://example.invalid/layer/query',
      observedAt: '2026-07-24T13:00:00Z',
      license: {
        type: 'public_record_review_required',
        redistributionAllowed: false,
        commercialUseAllowed: true,
      },
      metadata: { concurrencyTest: true },
    });
    const firstJob = await repository.startJob(dataSourceId, 'live_concurrent_first');
    const secondJob = await repository.startJob(dataSourceId, 'live_concurrent_second');
    const concurrentStream = `concurrent.${crypto.randomUUID()}`;
    const results = await Promise.allSettled([
      repository.persistPage({
        dataSourceId,
        ingestionJobId: firstJob,
        streamName: concurrentStream,
        records: [concurrentRecord],
        nextCursor: null,
        expectedCheckpointVersion: 0,
      }),
      repository.persistPage({
        dataSourceId,
        ingestionJobId: secondJob,
        streamName: concurrentStream,
        records: [concurrentRecord],
        nextCursor: null,
        expectedCheckpointVersion: 0,
      }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);

    const state = await adminClient.query(
      `SELECT
         (SELECT count(*)::int FROM raw_source_records
          WHERE data_source_id = $1 AND source_record_key = $2) AS raw_count,
         (SELECT seen_count::int FROM source_record_deduplication
          WHERE data_source_id = $1 AND source_record_key = $2) AS seen_count;`,
      [dataSourceId, concurrentKey],
    );
    expect(state.rows[0]).toEqual({ raw_count: 1, seen_count: 1 });
  });
});
