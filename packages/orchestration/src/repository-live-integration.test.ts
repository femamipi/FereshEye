import { randomBytes, randomUUID } from 'node:crypto';
import { AcquisitionRepository } from '@eagleeye/acquisition';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertSafeOrchestrationOperatorDatabaseRole } from './database-role.js';
import { OrchestrationRepository } from './repository.js';

const { Client, Pool } = pg;
const databaseUrl = process.env.DATABASE_URL;
const runLive = process.env.RUN_DB_INTEGRATION === '1' && Boolean(databaseUrl);
const describeLive = runLive ? describe : describe.skip;

describeLive('orchestration repository live integration', () => {
  const login = `orchestration_test_${randomBytes(8).toString('hex')}`;
  const password = randomBytes(24).toString('base64url');
  const operatorLogin = `orchestration_operator_test_${randomBytes(8).toString('hex')}`;
  const operatorPassword = randomBytes(24).toString('base64url');
  const dataSourceId = '13000000-0000-4000-8000-000000000001';
  let admin: InstanceType<typeof Client>;
  let workerPool: InstanceType<typeof Pool>;
  let operatorPool: InstanceType<typeof Pool>;
  let jobId: string | undefined;
  let ingestionJobId: string | undefined;
  let scheduleId: string | undefined;
  let scheduledJobId: string | undefined;
  let retryJobId: string | undefined;
  let replayJobId: string | undefined;
  let recoveryJobId: string | undefined;
  let recoveryIngestionJobId: string | undefined;
  let undispatchedJobId: string | undefined;
  let retentionJobId: string | undefined;

  beforeAll(async () => {
    admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query(`CREATE ROLE ${login} LOGIN INHERIT PASSWORD '${password}';`);
    await admin.query(`GRANT eagleeye_ingestion TO ${login};`);
    await admin.query(`CREATE ROLE ${operatorLogin} LOGIN INHERIT PASSWORD '${operatorPassword}';`);
    await admin.query(`GRANT eagleeye_orchestration_operator TO ${operatorLogin};`);

    const runtimeUrl = new URL(databaseUrl as string);
    runtimeUrl.username = login;
    runtimeUrl.password = password;
    workerPool = new Pool({ connectionString: runtimeUrl.toString(), max: 2 });
    const operatorUrl = new URL(databaseUrl as string);
    operatorUrl.username = operatorLogin;
    operatorUrl.password = operatorPassword;
    operatorPool = new Pool({ connectionString: operatorUrl.toString(), max: 2 });
  });

  afterAll(async () => {
    await workerPool?.end();
    await operatorPool?.end();
    if (ingestionJobId) {
      await admin?.query('DELETE FROM ingestion_jobs WHERE ingestion_job_id = $1;', [
        ingestionJobId,
      ]);
    }
    if (recoveryIngestionJobId) {
      await admin?.query('DELETE FROM ingestion_jobs WHERE ingestion_job_id = $1;', [
        recoveryIngestionJobId,
      ]);
    }
    if (jobId) {
      await admin?.query('DELETE FROM orchestration_jobs WHERE orchestration_job_id = $1;', [
        jobId,
      ]);
    }
    if (scheduledJobId) {
      await admin?.query('DELETE FROM orchestration_jobs WHERE orchestration_job_id = $1;', [
        scheduledJobId,
      ]);
    }
    if (retryJobId) {
      await admin?.query('DELETE FROM orchestration_jobs WHERE orchestration_job_id = $1;', [
        retryJobId,
      ]);
    }
    if (replayJobId) {
      await admin?.query('DELETE FROM orchestration_job_replays WHERE orchestration_job_id = $1;', [
        replayJobId,
      ]);
      await admin?.query('DELETE FROM orchestration_jobs WHERE orchestration_job_id = $1;', [
        replayJobId,
      ]);
    }
    if (recoveryJobId) {
      await admin?.query('DELETE FROM orchestration_jobs WHERE orchestration_job_id = $1;', [
        recoveryJobId,
      ]);
    }
    if (undispatchedJobId) {
      await admin?.query('DELETE FROM orchestration_jobs WHERE orchestration_job_id = $1;', [
        undispatchedJobId,
      ]);
    }
    if (retentionJobId) {
      await admin?.query('DELETE FROM orchestration_jobs WHERE orchestration_job_id = $1;', [
        retentionJobId,
      ]);
    }
    if (scheduleId) {
      await admin?.query(
        'DELETE FROM source_acquisition_schedules WHERE source_acquisition_schedule_id = $1;',
        [scheduleId],
      );
      await admin?.query('DELETE FROM source_acquisition_configs WHERE data_source_id = $1;', [
        dataSourceId,
      ]);
    }
    await admin?.query(`DROP ROLE IF EXISTS ${login};`);
    await admin?.query(`DROP ROLE IF EXISTS ${operatorLogin};`);
    await admin?.end();
  });

  it('creates and claims a durable job through the restricted ingestion role', async () => {
    const repository = new OrchestrationRepository(workerPool);
    jobId = await repository.createJob({
      dataSourceId,
      streamName: `live_${randomUUID().replaceAll('-', '')}`,
      scheduledFor: new Date(Date.now() - 1_000).toISOString(),
      maxAttempts: 5,
    });

    const claimed = await repository.claimJob({
      jobId,
      workerId: 'live-worker-1',
      leaseDurationSeconds: 60,
    });

    expect(claimed).toMatchObject({
      jobId,
      status: 'running',
      attemptCount: 1,
      leaseOwner: 'live-worker-1',
    });
    const persisted = await admin.query<{
      outbox_count: number;
      attempt_count: number;
    }>(
      `SELECT
         (SELECT count(*)::int FROM orchestration_outbox WHERE orchestration_job_id = $1)
           AS outbox_count,
         (SELECT count(*)::int FROM orchestration_job_attempts WHERE orchestration_job_id = $1)
           AS attempt_count;`,
      [jobId],
    );
    expect(persisted.rows[0]).toEqual({ outbox_count: 1, attempt_count: 1 });

    if (!claimed?.attemptId) {
      throw new Error('Claim did not create an orchestration attempt');
    }
    const acquisitionRepository = new AcquisitionRepository(workerPool);
    ingestionJobId = await acquisitionRepository.startJob(
      dataSourceId,
      'incremental',
      jobId,
      claimed.attemptId,
    );
    await acquisitionRepository.finishJob(ingestionJobId, {
      status: 'succeeded',
      recordsRead: 0,
      recordsInserted: 0,
      recordsUpdated: 0,
      recordsDuplicate: 0,
      recordsFailed: 0,
      errorSummary: null,
      sourceSnapshotUri: null,
    });
    await repository.completeJob({
      jobId,
      attemptId: claimed.attemptId,
      workerId: 'live-worker-1',
    });

    const completed = await admin.query<{
      job_status: string;
      attempt_outcome: string;
      linked_attempt_id: string;
    }>(
      `SELECT
         oj.status AS job_status,
         oja.outcome AS attempt_outcome,
         ij.orchestration_job_attempt_id AS linked_attempt_id
       FROM orchestration_jobs oj
       JOIN orchestration_job_attempts oja USING (orchestration_job_id)
       JOIN ingestion_jobs ij USING (orchestration_job_id)
       WHERE oj.orchestration_job_id = $1;`,
      [jobId],
    );
    expect(completed.rows[0]).toEqual({
      job_status: 'succeeded',
      attempt_outcome: 'succeeded',
      linked_attempt_id: claimed.attemptId,
    });
  });

  it('does not let the worker role alter schedule policy columns', async () => {
    await expect(
      workerPool.query('UPDATE source_acquisition_schedules SET enabled = false WHERE false;'),
    ).rejects.toThrow('permission denied');
  });

  it('commits retry state, attempt outcome, and delayed outbox together', async () => {
    const repository = new OrchestrationRepository(workerPool);
    retryJobId = await repository.createJob({
      dataSourceId,
      streamName: `retry_${randomUUID().replaceAll('-', '')}`,
      scheduledFor: new Date(Date.now() - 1_000).toISOString(),
      maxAttempts: 5,
    });
    const claimed = await repository.claimJob({
      jobId: retryJobId,
      workerId: 'live-worker-1',
      leaseDurationSeconds: 60,
    });
    if (!claimed?.attemptId) {
      throw new Error('Retry test job was not claimed');
    }
    await repository.recordFailure({
      jobId: claimed.jobId,
      attemptId: claimed.attemptId,
      workerId: 'live-worker-1',
      retryable: true,
      retryAt: '2099-07-24T12:00:00.000Z',
      errorSummary: { type: 'SourceHttpError', status: 503, retryable: true },
    });

    const persisted = await admin.query<{
      job_status: string;
      attempt_outcome: string;
      retry_outbox_count: number;
      error_message_present: boolean;
    }>(
      `SELECT
         j.status AS job_status,
         a.outcome AS attempt_outcome,
         (
           SELECT count(*)::int
           FROM orchestration_outbox o
           WHERE o.orchestration_job_id = j.orchestration_job_id
             AND o.message_type = 'acquisition.run'
             AND o.available_at = '2099-07-24T12:00:00.000Z'
         ) AS retry_outbox_count,
         j.last_error_summary ? 'message' AS error_message_present
       FROM orchestration_jobs j
       JOIN orchestration_job_attempts a USING (orchestration_job_id)
       WHERE j.orchestration_job_id = $1;`,
      [retryJobId],
    );
    expect(persisted.rows[0]).toEqual({
      job_status: 'retry_scheduled',
      attempt_outcome: 'retry_scheduled',
      retry_outbox_count: 1,
      error_message_present: false,
    });
  });

  it('replays a dead letter with preserved history and operator attribution', async () => {
    const repository = new OrchestrationRepository(workerPool);
    replayJobId = await repository.createJob({
      dataSourceId,
      streamName: `replay_${randomUUID().replaceAll('-', '')}`,
      scheduledFor: new Date(Date.now() - 1_000).toISOString(),
      maxAttempts: 1,
    });
    const claimed = await repository.claimJob({
      jobId: replayJobId,
      workerId: 'live-worker-1',
      leaseDurationSeconds: 60,
    });
    if (!claimed?.attemptId) {
      throw new Error('Replay test job was not claimed');
    }
    await repository.recordFailure({
      jobId: claimed.jobId,
      attemptId: claimed.attemptId,
      workerId: 'live-worker-1',
      retryable: false,
      retryAt: null,
      errorSummary: { type: 'ValidationError', retryable: false },
    });
    await expect(
      repository.replayDeadLetter({
        jobId: replayJobId,
        reason: 'Source mapping was reviewed and corrected',
        additionalAttempts: 2,
        availableAt: '2099-07-24T12:00:00.000Z',
      }),
    ).rejects.toMatchObject({ code: '42501' });
    const operatorRepository = new OrchestrationRepository(operatorPool);
    await expect(assertSafeOrchestrationOperatorDatabaseRole(operatorPool)).resolves.toEqual({
      roleName: operatorLogin,
    });
    await expect(
      operatorRepository.replayDeadLetter({
        jobId: replayJobId,
        reason: 'Source mapping was reviewed and corrected',
        additionalAttempts: 2,
        availableAt: '2099-07-24T12:00:00.000Z',
      }),
    ).resolves.toMatchObject({ requestedBy: operatorLogin });

    const persisted = await admin.query<{
      status: string;
      attempt_count: number;
      max_attempts: number;
      attempt_history_count: number;
      replay_count: number;
      run_outbox_count: number;
    }>(
      `SELECT
         j.status,
         j.attempt_count,
         j.max_attempts,
         (SELECT count(*)::int FROM orchestration_job_attempts a
           WHERE a.orchestration_job_id = j.orchestration_job_id) AS attempt_history_count,
         (SELECT count(*)::int FROM orchestration_job_replays r
           WHERE r.orchestration_job_id = j.orchestration_job_id
             AND r.requested_by = $2) AS replay_count,
         (SELECT count(*)::int FROM orchestration_outbox o
           WHERE o.orchestration_job_id = j.orchestration_job_id
             AND o.message_type = 'acquisition.run') AS run_outbox_count
       FROM orchestration_jobs j
       WHERE j.orchestration_job_id = $1;`,
      [replayJobId, operatorLogin],
    );
    expect(persisted.rows[0]).toEqual({
      status: 'queued',
      attempt_count: 1,
      max_attempts: 3,
      attempt_history_count: 1,
      replay_count: 1,
      run_outbox_count: 2,
    });
  });

  it('recovers an expired worker lease and finalizes its orphan ingestion run', async () => {
    const repository = new OrchestrationRepository(workerPool);
    recoveryJobId = await repository.createJob({
      dataSourceId,
      streamName: `recovery_${randomUUID().replaceAll('-', '')}`,
      scheduledFor: new Date(Date.now() - 1_000).toISOString(),
      maxAttempts: 2,
    });
    const claimed = await repository.claimJob({
      jobId: recoveryJobId,
      workerId: 'crashed-worker',
      leaseDurationSeconds: 60,
    });
    if (!claimed?.attemptId) {
      throw new Error('Recovery test job was not claimed');
    }
    const acquisitionRepository = new AcquisitionRepository(workerPool);
    recoveryIngestionJobId = await acquisitionRepository.startJob(
      dataSourceId,
      'incremental',
      recoveryJobId,
      claimed.attemptId,
    );
    await admin.query(
      `UPDATE orchestration_jobs
       SET lease_expires_at = clock_timestamp() - interval '1 minute'
       WHERE orchestration_job_id = $1;`,
      [recoveryJobId],
    );

    await expect(
      repository.recoverExpiredJobs({
        limit: 10,
      }),
    ).resolves.toBe(1);

    const persisted = await admin.query<{
      job_status: string;
      attempt_outcome: string;
      ingestion_status: string;
      error_type: string;
      retry_outbox_count: number;
    }>(
      `SELECT
         j.status AS job_status,
         a.outcome AS attempt_outcome,
         i.status AS ingestion_status,
         i.error_summary->>'type' AS error_type,
         (SELECT count(*)::int FROM orchestration_outbox o
           WHERE o.orchestration_job_id = j.orchestration_job_id
             AND o.message_type = 'acquisition.run') AS retry_outbox_count
       FROM orchestration_jobs j
       JOIN orchestration_job_attempts a USING (orchestration_job_id)
       JOIN ingestion_jobs i USING (orchestration_job_id)
       WHERE j.orchestration_job_id = $1;`,
      [recoveryJobId],
    );
    expect(persisted.rows[0]).toEqual({
      job_status: 'retry_scheduled',
      attempt_outcome: 'abandoned',
      ingestion_status: 'failed',
      error_type: 'WorkerLeaseExpired',
      retry_outbox_count: 2,
    });
  });

  it('recreates an outbox event for queued work whose broker delivery disappeared', async () => {
    const repository = new OrchestrationRepository(workerPool);
    undispatchedJobId = await repository.createJob({
      dataSourceId,
      streamName: `undispatched_${randomUUID().replaceAll('-', '')}`,
      scheduledFor: '2026-07-24T11:00:00.000Z',
      availableAt: '2026-07-24T11:00:00.000Z',
      maxAttempts: 5,
    });
    await admin.query(
      `UPDATE orchestration_outbox
       SET status = 'published',
           published_at = clock_timestamp()
       WHERE orchestration_job_id = $1;`,
      [undispatchedJobId],
    );

    await expect(
      repository.recoverUndispatchedJobs({
        now: '2026-07-24T12:00:00.000Z',
        limit: 10,
        visibilityTimeoutSeconds: 300,
      }),
    ).resolves.toBe(1);
    const pending = await admin.query<{ count: number }>(
      `SELECT count(*)::int
       FROM orchestration_outbox
       WHERE orchestration_job_id = $1
         AND status = 'pending'
         AND last_error = 'MissingBrokerDelivery';`,
      [undispatchedJobId],
    );
    expect(pending.rows[0]?.count).toBe(1);

    await admin.query(
      `UPDATE orchestration_outbox
       SET status = 'published',
           published_at = clock_timestamp()
       WHERE orchestration_job_id = $1
         AND status = 'pending';`,
      [undispatchedJobId],
    );
    await expect(
      repository.recoverUndispatchedJobs({
        now: '2026-07-24T12:01:00.000Z',
        limit: 10,
        visibilityTimeoutSeconds: 300,
      }),
    ).resolves.toBe(0);

    for (const timestamp of ['2026-07-24T12:06:00.000Z', '2026-07-24T12:12:00.000Z']) {
      await expect(
        repository.recoverUndispatchedJobs({
          now: timestamp,
          limit: 10,
          visibilityTimeoutSeconds: 300,
        }),
      ).resolves.toBe(1);
      await admin.query(
        `UPDATE orchestration_outbox
         SET status = 'published',
             published_at = clock_timestamp()
         WHERE orchestration_job_id = $1
           AND status = 'pending';`,
        [undispatchedJobId],
      );
    }
    await expect(
      repository.recoverUndispatchedJobs({
        now: '2026-07-24T12:18:00.000Z',
        limit: 10,
        visibilityTimeoutSeconds: 300,
      }),
    ).resolves.toBe(1);
    const exhausted = await admin.query<{ status: string; dead_events: number }>(
      `SELECT
         job.status,
         (SELECT count(*)::integer
          FROM orchestration_outbox outbox
          WHERE outbox.orchestration_job_id = job.orchestration_job_id
            AND outbox.message_type = 'acquisition.dead') AS dead_events
       FROM orchestration_jobs job
       WHERE job.orchestration_job_id = $1;`,
      [undispatchedJobId],
    );
    expect(exhausted.rows[0]).toEqual({ status: 'dead_lettered', dead_events: 1 });
  });

  it('schedules one approved incremental window and advances its watermark on success', async () => {
    await admin.query(
      `INSERT INTO source_acquisition_configs (
         data_source_id, connector_type, base_url, configuration, approval_status,
         approved_by, approved_at, enabled
       )
       VALUES (
         $1, 'arcgis_feature_service', 'https://example.invalid/layer/',
         '{"recordType":"assessor.parcel","sourceKeyField":"id","observedAtField":"updated_at","orderByFields":["id ASC"]}',
         'approved', 'live-test', clock_timestamp(), true
       );`,
      [dataSourceId],
    );
    const insertedSchedule = await admin.query<{ source_acquisition_schedule_id: string }>(
      `INSERT INTO source_acquisition_schedules (
         data_source_id, stream_name, interval_seconds, initial_lookback_seconds,
         overlap_seconds, next_run_at, max_attempts
       )
       VALUES ($1, $2, 3600, 86400, 300, '2026-07-24T10:00:00.000Z', 5)
       RETURNING source_acquisition_schedule_id;`,
      [dataSourceId, `scheduled_${randomUUID().replaceAll('-', '')}`],
    );
    scheduleId = insertedSchedule.rows[0]?.source_acquisition_schedule_id;
    if (!scheduleId) {
      throw new Error('Schedule was not created');
    }

    const repository = new OrchestrationRepository(workerPool);
    const concurrentCycles = await Promise.all([
      repository.scheduleDueJobs({
        now: '2026-07-24T12:30:00.000Z',
        limit: 10,
      }),
      repository.scheduleDueJobs({
        now: '2026-07-24T12:30:00.000Z',
        limit: 10,
      }),
    ]);
    const jobs = concurrentCycles.flat();
    expect(jobs).toHaveLength(1);
    scheduledJobId = jobs[0]?.jobId;
    expect(jobs[0]).toMatchObject({
      scheduleId,
      status: 'queued',
      scheduledFor: '2026-07-24T10:00:00.000Z',
      window: {
        start: '2026-07-23T12:30:00.000Z',
        end: '2026-07-24T12:30:00.000Z',
      },
    });
    await expect(
      repository.scheduleDueJobs({
        now: '2026-07-24T13:30:00.000Z',
        limit: 10,
      }),
    ).resolves.toEqual([]);

    const claimed = await repository.claimJob({
      jobId: scheduledJobId as string,
      workerId: 'live-worker-1',
      leaseDurationSeconds: 60,
    });
    if (!claimed?.attemptId) {
      throw new Error('Scheduled job was not claimable');
    }
    await repository.completeJob({
      jobId: claimed.jobId,
      attemptId: claimed.attemptId,
      workerId: 'live-worker-1',
    });
    const schedule = await admin.query<{
      next_run_at: Date;
      last_window_end: Date;
    }>(
      `SELECT next_run_at, last_window_end
       FROM source_acquisition_schedules
       WHERE source_acquisition_schedule_id = $1;`,
      [scheduleId],
    );
    expect(schedule.rows[0]?.next_run_at.toISOString()).toBe('2026-07-24T13:00:00.000Z');
    expect(schedule.rows[0]?.last_window_end.toISOString()).toBe('2026-07-24T12:30:00.000Z');
  });

  it('purges published outbox history through the bounded worker function', async () => {
    const repository = new OrchestrationRepository(workerPool);
    retentionJobId = await repository.createJob({
      dataSourceId,
      streamName: `retention_${randomUUID().replaceAll('-', '')}`,
      scheduledFor: '2026-07-20T12:00:00.000Z',
      availableAt: '2026-07-20T12:00:00.000Z',
      maxAttempts: 1,
    });
    await admin.query(
      `UPDATE orchestration_outbox
       SET status = 'published',
           published_at = clock_timestamp() - interval '2 days'
       WHERE orchestration_job_id = $1;`,
      [retentionJobId],
    );

    await expect(
      repository.purgePublishedOutbox({ retentionDays: 1, limit: 100 }),
    ).resolves.toBeGreaterThanOrEqual(1);
    const retained = await admin.query<{ count: number }>(
      `SELECT count(*)::integer AS count
       FROM orchestration_outbox
       WHERE orchestration_job_id = $1;`,
      [retentionJobId],
    );
    expect(retained.rows[0]?.count).toBe(0);
  });
});
