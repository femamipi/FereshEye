import { randomUUID } from 'node:crypto';
import type { Pool, QueryResultRow } from 'pg';
import type { RetryPolicy } from './retry-policy.js';

export type OrchestrationJobStatus =
  'queued' | 'running' | 'retry_scheduled' | 'succeeded' | 'dead_lettered' | 'cancelled';

export interface PollingWindow {
  start: string;
  end: string;
}

export interface OrchestrationJob {
  jobId: string;
  attemptId: string | null;
  scheduleId: string | null;
  dataSourceId: string;
  streamName: string;
  jobType: string;
  status: OrchestrationJobStatus;
  scheduledFor: string;
  window: PollingWindow | null;
  availableAt: string;
  attemptCount: number;
  maxAttempts: number;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  correlationId: string;
}

interface JobRow extends QueryResultRow {
  orchestration_job_id: string;
  source_acquisition_schedule_id: string | null;
  data_source_id: string;
  stream_name: string;
  job_type: string;
  status: OrchestrationJobStatus;
  scheduled_for: Date | string;
  window_start: Date | string | null;
  window_end: Date | string | null;
  available_at: Date | string;
  attempt_count: number;
  max_attempts: number;
  lease_owner: string | null;
  lease_expires_at: Date | string | null;
  correlation_id: string;
}

export interface OrchestrationOutboxMessage {
  outboxId: string;
  jobId: string;
  messageType: 'acquisition.run' | 'acquisition.dead';
}

interface OutboxRow extends QueryResultRow {
  orchestration_outbox_id: string;
  orchestration_job_id: string;
  message_type: 'acquisition.run' | 'acquisition.dead';
}

type OrchestrationPool = Pick<Pool, 'connect' | 'query'>;

export class OrchestrationRepository {
  constructor(private readonly pool: OrchestrationPool) {}

  async createJob(input: {
    scheduleId?: string | null;
    dataSourceId: string;
    streamName: string;
    jobType?: string;
    scheduledFor: string;
    window?: PollingWindow | null;
    availableAt?: string;
    maxAttempts: number;
    correlationId?: string;
  }): Promise<string> {
    const client = await this.pool.connect();
    const jobId = randomUUID();
    try {
      await client.query('BEGIN;');
      await client.query(
        `INSERT INTO orchestration_jobs (
           orchestration_job_id, source_acquisition_schedule_id, data_source_id,
           stream_name, job_type, status, scheduled_for, window_start, window_end,
           available_at, max_attempts, correlation_id
         )
         VALUES (
           $1, $2, $3, $4, $5, 'queued', $6, $7, $8, $9, $10, $11
         );`,
        [
          jobId,
          input.scheduleId ?? null,
          input.dataSourceId,
          input.streamName,
          input.jobType ?? 'incremental',
          input.scheduledFor,
          input.window?.start ?? null,
          input.window?.end ?? null,
          input.availableAt ?? input.scheduledFor,
          input.maxAttempts,
          input.correlationId ?? randomUUID(),
        ],
      );
      await client.query(
        `INSERT INTO orchestration_outbox (
           orchestration_job_id, message_type, status, available_at
         )
         VALUES ($1, 'acquisition.run', 'pending', $2);`,
        [jobId, input.availableAt ?? input.scheduledFor],
      );
      await client.query('COMMIT;');
      return jobId;
    } catch (error) {
      await client.query('ROLLBACK;');
      throw error;
    } finally {
      client.release();
    }
  }

  async scheduleDueJobs(input: { now?: string; limit: number }): Promise<OrchestrationJob[]> {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 1_000) {
      throw new RangeError('Schedule batch limit must be an integer between 1 and 1000');
    }
    const now = input.now ? parseTimestamp(input.now, 'Scheduler time').toISOString() : null;
    const result = await this.pool.query<JobRow>(
      `WITH parameters AS MATERIALIZED (
         SELECT COALESCE($1::timestamptz, clock_timestamp()) AS cycle_at
       ),
       due AS MATERIALIZED (
         SELECT
           s.source_acquisition_schedule_id,
           s.data_source_id,
           s.stream_name,
           s.interval_seconds,
           s.initial_lookback_seconds,
           s.overlap_seconds,
           s.next_run_at,
           s.last_window_end,
           s.max_attempts,
           parameters.cycle_at
         FROM source_acquisition_schedules s
         JOIN source_acquisition_configs c USING (data_source_id)
         CROSS JOIN parameters
         WHERE s.enabled
           AND s.next_run_at <= parameters.cycle_at
           AND c.enabled
           AND c.approval_status = 'approved'
           AND NOT EXISTS (
             SELECT 1
             FROM orchestration_jobs j
             WHERE j.source_acquisition_schedule_id = s.source_acquisition_schedule_id
               AND j.status IN ('queued', 'running', 'retry_scheduled')
           )
         ORDER BY s.next_run_at, s.source_acquisition_schedule_id
         FOR UPDATE OF s SKIP LOCKED
         LIMIT $2
       ),
       prepared AS MATERIALIZED (
         SELECT
           due.*,
           CASE
             WHEN proposed.proposed_start < due.cycle_at THEN proposed.proposed_start
             ELSE due.cycle_at - interval '1 millisecond'
           END AS window_start,
           due.next_run_at + make_interval(
             secs => due.interval_seconds * (
               floor(
                 GREATEST(0, EXTRACT(EPOCH FROM (due.cycle_at - due.next_run_at)))
                 / due.interval_seconds
               )::integer + 1
             )
           ) AS following_run_at
         FROM due
         CROSS JOIN LATERAL (
           SELECT CASE
             WHEN due.last_window_end IS NOT NULL
               THEN due.last_window_end - make_interval(secs => due.overlap_seconds)
             ELSE due.cycle_at - make_interval(secs => due.initial_lookback_seconds)
           END AS proposed_start
         ) proposed
       ),
       inserted_jobs AS (
         INSERT INTO orchestration_jobs (
           orchestration_job_id, source_acquisition_schedule_id, data_source_id,
           stream_name, job_type, status, scheduled_for, window_start, window_end,
           available_at, max_attempts, correlation_id
         )
         SELECT
           gen_random_uuid(), source_acquisition_schedule_id, data_source_id,
           stream_name, 'incremental', 'queued', next_run_at, window_start, cycle_at,
           cycle_at, max_attempts, gen_random_uuid()
         FROM prepared
         RETURNING
           orchestration_job_id, source_acquisition_schedule_id, data_source_id,
           stream_name, job_type, status, scheduled_for, window_start, window_end,
           available_at, attempt_count, max_attempts, lease_owner, lease_expires_at,
           correlation_id
       ),
       inserted_outbox AS (
         INSERT INTO orchestration_outbox (
           orchestration_job_id, message_type, available_at
         )
         SELECT orchestration_job_id, 'acquisition.run', available_at
         FROM inserted_jobs
         RETURNING orchestration_job_id
       ),
       updated_schedules AS (
         UPDATE source_acquisition_schedules schedule
         SET next_run_at = prepared.following_run_at,
             updated_at = clock_timestamp()
         FROM prepared
         WHERE schedule.source_acquisition_schedule_id =
           prepared.source_acquisition_schedule_id
         RETURNING schedule.source_acquisition_schedule_id
       )
       SELECT inserted_jobs.*
       FROM inserted_jobs
       JOIN inserted_outbox USING (orchestration_job_id)
       ORDER BY inserted_jobs.scheduled_for, inserted_jobs.orchestration_job_id;`,
      [now, input.limit],
    );
    return result.rows.map((row) => mapJob(row));
  }

  async getJob(jobId: string): Promise<OrchestrationJob | null> {
    const result = await this.pool.query<JobRow>(
      `${jobProjection}
       WHERE orchestration_job_id = $1;`,
      [jobId],
    );
    return result.rows[0] ? mapJob(result.rows[0]) : null;
  }

  async getRetryPolicy(jobId: string): Promise<RetryPolicy> {
    const result = await this.pool.query<{
      max_attempts: number;
      base_retry_delay_ms: number;
      maximum_retry_delay_ms: number;
    }>(
      `SELECT
         j.max_attempts,
         COALESCE(s.base_retry_delay_ms, 30000) AS base_retry_delay_ms,
         COALESCE(s.maximum_retry_delay_ms, 3600000) AS maximum_retry_delay_ms
       FROM orchestration_jobs j
       LEFT JOIN source_acquisition_schedules s
         ON s.source_acquisition_schedule_id = j.source_acquisition_schedule_id
       WHERE j.orchestration_job_id = $1;`,
      [jobId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error(`Orchestration job ${jobId} was not found`);
    }
    return {
      maxAttempts: row.max_attempts,
      baseDelayMs: row.base_retry_delay_ms,
      maximumDelayMs: row.maximum_retry_delay_ms,
      jitterRatio: 0.2,
    };
  }

  async claimJob(input: {
    jobId: string;
    workerId: string;
    leaseDurationSeconds: number;
  }): Promise<OrchestrationJob | null> {
    if (
      !Number.isInteger(input.leaseDurationSeconds) ||
      input.leaseDurationSeconds < 30 ||
      input.leaseDurationSeconds > 3_600
    ) {
      throw new RangeError('leaseDurationSeconds must be an integer between 30 and 3600');
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN;');
      const claimed = await client.query<JobRow>(
        `UPDATE orchestration_jobs
         SET status = 'running',
             attempt_count = attempt_count + 1,
             lease_owner = $2,
             lease_expires_at =
               clock_timestamp() + make_interval(secs => $3),
             updated_at = clock_timestamp()
         WHERE orchestration_job_id = $1
           AND status IN ('queued', 'retry_scheduled')
           AND available_at <= clock_timestamp()
           AND attempt_count < max_attempts
         RETURNING
           orchestration_job_id, source_acquisition_schedule_id, data_source_id,
           stream_name, job_type, status, scheduled_for, window_start, window_end,
           available_at, attempt_count, max_attempts, lease_owner, lease_expires_at,
           correlation_id;`,
        [input.jobId, input.workerId, input.leaseDurationSeconds],
      );
      const row = claimed.rows[0];
      if (!row) {
        await client.query('COMMIT;');
        return null;
      }

      const attempt = await client.query<{ orchestration_job_attempt_id: string }>(
        `INSERT INTO orchestration_job_attempts (
           orchestration_job_id, attempt_number, worker_id, outcome
         )
         VALUES ($1, $2, $3, 'running')
         RETURNING orchestration_job_attempt_id;`,
        [row.orchestration_job_id, row.attempt_count, input.workerId],
      );
      await client.query('COMMIT;');
      return mapJob(row, attempt.rows[0]?.orchestration_job_attempt_id ?? null);
    } catch (error) {
      await client.query('ROLLBACK;');
      throw error;
    } finally {
      client.release();
    }
  }

  async renewLease(input: {
    jobId: string;
    attemptId: string;
    workerId: string;
    leaseDurationSeconds: number;
  }): Promise<void> {
    if (
      !Number.isInteger(input.leaseDurationSeconds) ||
      input.leaseDurationSeconds < 30 ||
      input.leaseDurationSeconds > 3_600
    ) {
      throw new RangeError('leaseDurationSeconds must be an integer between 30 and 3600');
    }
    const result = await this.pool.query(
      `UPDATE orchestration_jobs j
       SET lease_expires_at = clock_timestamp() + make_interval(secs => $4),
           updated_at = clock_timestamp()
       WHERE j.orchestration_job_id = $1
         AND j.status = 'running'
         AND j.lease_owner = $3
         AND j.lease_expires_at > clock_timestamp()
         AND EXISTS (
           SELECT 1
           FROM orchestration_job_attempts a
           WHERE a.orchestration_job_attempt_id = $2
             AND a.orchestration_job_id = j.orchestration_job_id
             AND a.worker_id = $3
             AND a.outcome = 'running'
         );`,
      [input.jobId, input.attemptId, input.workerId, input.leaseDurationSeconds],
    );
    if (result.rowCount !== 1) {
      throw new LeaseLostError(input.jobId);
    }
  }

  async completeJob(input: { jobId: string; attemptId: string; workerId: string }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN;');
      const completed = await client.query(
        `UPDATE orchestration_jobs
         SET status = 'succeeded',
             lease_owner = NULL,
             lease_expires_at = NULL,
             completed_at = clock_timestamp(),
             updated_at = clock_timestamp()
         WHERE orchestration_job_id = $1
           AND status = 'running'
           AND lease_owner = $2
           AND lease_expires_at > clock_timestamp();`,
        [input.jobId, input.workerId],
      );
      if (completed.rowCount !== 1) {
        throw new LeaseLostError(input.jobId);
      }
      const attempt = await client.query(
        `UPDATE orchestration_job_attempts
         SET outcome = 'succeeded',
             completed_at = clock_timestamp(),
             retryable = false
         WHERE orchestration_job_attempt_id = $1
           AND orchestration_job_id = $2
           AND worker_id = $3
           AND outcome = 'running';`,
        [input.attemptId, input.jobId, input.workerId],
      );
      if (attempt.rowCount !== 1) {
        throw new Error(`Active orchestration attempt was not found for job ${input.jobId}`);
      }
      await client.query(
        `UPDATE source_acquisition_schedules s
         SET last_window_end = GREATEST(
               COALESCE(s.last_window_end, '-infinity'::timestamptz),
               j.window_end
             ),
             updated_at = clock_timestamp()
         FROM orchestration_jobs j
         WHERE j.orchestration_job_id = $1
           AND j.source_acquisition_schedule_id = s.source_acquisition_schedule_id
           AND j.window_end IS NOT NULL;`,
        [input.jobId],
      );
      await client.query('COMMIT;');
    } catch (error) {
      await client.query('ROLLBACK;');
      throw error;
    } finally {
      client.release();
    }
  }

  async recordFailure(input: {
    jobId: string;
    attemptId: string;
    workerId: string;
    retryable: boolean;
    retryAt: string | null;
    errorSummary: Record<string, string | number | boolean | null>;
  }): Promise<'retry_scheduled' | 'dead_lettered'> {
    const retryAt = input.retryAt ? parseTimestamp(input.retryAt, 'Retry time') : null;
    const nextStatus = input.retryable && retryAt ? 'retry_scheduled' : 'dead_lettered';
    const messageType = nextStatus === 'retry_scheduled' ? 'acquisition.run' : 'acquisition.dead';
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN;');
      const updated = await client.query(
        `UPDATE orchestration_jobs
         SET status = $4,
             available_at = COALESCE($5::timestamptz, available_at),
             dispatch_recovery_count =
               CASE WHEN $4 = 'retry_scheduled' THEN 0 ELSE dispatch_recovery_count END,
             last_dispatched_at =
               CASE WHEN $4 = 'retry_scheduled' THEN NULL ELSE last_dispatched_at END,
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error_summary = $6::jsonb,
             last_error_retryable = $7,
             completed_at = CASE WHEN $4 = 'dead_lettered' THEN clock_timestamp() ELSE NULL END,
             updated_at = clock_timestamp()
         WHERE orchestration_job_id = $1
           AND status = 'running'
           AND lease_owner = $3
           AND lease_expires_at > clock_timestamp()
           AND EXISTS (
             SELECT 1
             FROM orchestration_job_attempts a
             WHERE a.orchestration_job_attempt_id = $2
               AND a.orchestration_job_id = orchestration_jobs.orchestration_job_id
               AND a.worker_id = $3
               AND a.outcome = 'running'
           );`,
        [
          input.jobId,
          input.attemptId,
          input.workerId,
          nextStatus,
          retryAt?.toISOString() ?? null,
          JSON.stringify(input.errorSummary),
          input.retryable,
        ],
      );
      if (updated.rowCount !== 1) {
        throw new LeaseLostError(input.jobId);
      }
      const attempt = await client.query(
        `UPDATE orchestration_job_attempts
         SET outcome = $4,
             completed_at = clock_timestamp(),
             retryable = $5,
             error_summary = $6::jsonb
         WHERE orchestration_job_attempt_id = $2
           AND orchestration_job_id = $1
           AND worker_id = $3
           AND outcome = 'running';`,
        [
          input.jobId,
          input.attemptId,
          input.workerId,
          nextStatus,
          input.retryable,
          JSON.stringify(input.errorSummary),
        ],
      );
      if (attempt.rowCount !== 1) {
        throw new Error(`Active orchestration attempt was not found for job ${input.jobId}`);
      }
      await client.query(
        `INSERT INTO orchestration_outbox (
           orchestration_job_id, message_type, available_at
         )
         VALUES ($1, $2, COALESCE($3::timestamptz, clock_timestamp()));`,
        [input.jobId, messageType, retryAt?.toISOString() ?? null],
      );
      await client.query('COMMIT;');
      return nextStatus;
    } catch (error) {
      await client.query('ROLLBACK;');
      throw error;
    } finally {
      client.release();
    }
  }

  async claimOutbox(input: {
    workerId: string;
    limit: number;
    leaseDurationSeconds: number;
  }): Promise<OrchestrationOutboxMessage[]> {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 1_000) {
      throw new RangeError('Outbox batch limit must be an integer between 1 and 1000');
    }
    if (
      !Number.isInteger(input.leaseDurationSeconds) ||
      input.leaseDurationSeconds < 10 ||
      input.leaseDurationSeconds > 300
    ) {
      throw new RangeError('Outbox lease must be an integer between 10 and 300 seconds');
    }
    const result = await this.pool.query<OutboxRow>(
      `WITH selected AS (
         SELECT orchestration_outbox_id
         FROM orchestration_outbox
         WHERE status = 'pending'
           AND available_at <= clock_timestamp()
         ORDER BY available_at, orchestration_outbox_id
         FOR UPDATE SKIP LOCKED
         LIMIT $2
       )
       UPDATE orchestration_outbox o
       SET status = 'publishing',
           lock_owner = $1,
           lock_expires_at = clock_timestamp() + make_interval(secs => $3),
           publish_attempts = publish_attempts + 1
       FROM selected
       WHERE o.orchestration_outbox_id = selected.orchestration_outbox_id
       RETURNING
         o.orchestration_outbox_id, o.orchestration_job_id, o.message_type;`,
      [input.workerId, input.limit, input.leaseDurationSeconds],
    );
    return result.rows.map((row) => ({
      outboxId: row.orchestration_outbox_id,
      jobId: row.orchestration_job_id,
      messageType: row.message_type,
    }));
  }

  async markOutboxPublished(outboxId: string, workerId: string): Promise<void> {
    const result = await this.pool.query<{ marked_count: number }>(
      `WITH marked AS (
         UPDATE orchestration_outbox
         SET status = 'published',
             lock_owner = NULL,
             lock_expires_at = NULL,
             published_at = clock_timestamp(),
             last_error = NULL
         WHERE orchestration_outbox_id = $1
           AND status = 'publishing'
           AND lock_owner = $2
         RETURNING orchestration_job_id, message_type
       ),
       dispatched AS (
         UPDATE orchestration_jobs job
         SET last_dispatched_at = clock_timestamp(),
             updated_at = clock_timestamp()
         FROM marked
         WHERE job.orchestration_job_id = marked.orchestration_job_id
           AND marked.message_type = 'acquisition.run'
         RETURNING job.orchestration_job_id
       )
       SELECT count(*)::integer AS marked_count FROM marked;`,
      [outboxId, workerId],
    );
    if (result.rows[0]?.marked_count !== 1) {
      throw new Error(`Outbox lease was lost for ${outboxId}`);
    }
  }

  async releaseOutbox(outboxId: string, workerId: string, errorType: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE orchestration_outbox
       SET status = 'pending',
           lock_owner = NULL,
           lock_expires_at = NULL,
           last_error = left($3, 500)
       WHERE orchestration_outbox_id = $1
         AND status = 'publishing'
         AND lock_owner = $2;`,
      [outboxId, workerId, errorType],
    );
    if (result.rowCount !== 1) {
      throw new Error(`Outbox lease was lost for ${outboxId}`);
    }
  }

  async replayDeadLetter(input: {
    jobId: string;
    reason: string;
    additionalAttempts: number;
    availableAt?: string;
  }): Promise<{ requestedBy: string; priorAttemptCount: number; maxAttempts: number }> {
    const reason = input.reason.trim();
    if (reason.length < 10 || reason.length > 500) {
      throw new RangeError('Replay reason must contain between 10 and 500 characters');
    }
    if (
      !Number.isInteger(input.additionalAttempts) ||
      input.additionalAttempts < 1 ||
      input.additionalAttempts > 20
    ) {
      throw new RangeError('Replay additional attempts must be an integer between 1 and 20');
    }
    const availableAt = input.availableAt
      ? parseTimestamp(input.availableAt, 'Replay availability').toISOString()
      : null;
    const result = await this.pool.query<{
      requested_by: string;
      prior_attempt_count: number;
      resulting_max_attempts: number;
    }>(
      `SELECT requested_by, prior_attempt_count, resulting_max_attempts
       FROM replay_orchestration_dead_letter($1, $2, $3, $4);`,
      [input.jobId, input.additionalAttempts, reason, availableAt],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error(`Dead-lettered job ${input.jobId} was not replayed`);
    }
    return {
      requestedBy: row.requested_by,
      priorAttemptCount: row.prior_attempt_count,
      maxAttempts: row.resulting_max_attempts,
    };
  }

  async purgePublishedOutbox(input: { retentionDays: number; limit: number }): Promise<number> {
    if (
      !Number.isInteger(input.retentionDays) ||
      input.retentionDays < 1 ||
      input.retentionDays > 3_650
    ) {
      throw new RangeError('Outbox retention days must be an integer between 1 and 3650');
    }
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 10_000) {
      throw new RangeError('Outbox purge limit must be an integer between 1 and 10000');
    }
    const result = await this.pool.query<{ deleted_count: number }>(
      `SELECT purge_published_orchestration_outbox($1, $2) AS deleted_count;`,
      [input.retentionDays, input.limit],
    );
    return result.rows[0]?.deleted_count ?? 0;
  }

  async recoverExpiredJobs(input: { now?: string; limit: number }): Promise<number> {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 1_000) {
      throw new RangeError('Recovery batch limit must be an integer between 1 and 1000');
    }
    const now = input.now ? parseTimestamp(input.now, 'Recovery time').toISOString() : null;
    const result = await this.pool.query<{ recovered_count: number }>(
      `WITH parameters AS MATERIALIZED (
         SELECT COALESCE($1::timestamptz, clock_timestamp()) AS cycle_at
       ),
       expired AS MATERIALIZED (
         SELECT
           job.orchestration_job_id,
           attempt.orchestration_job_attempt_id,
           job.attempt_count,
           job.max_attempts,
           COALESCE(schedule.base_retry_delay_ms, 30000) AS base_retry_delay_ms,
           COALESCE(schedule.maximum_retry_delay_ms, 3600000) AS maximum_retry_delay_ms,
           parameters.cycle_at
         FROM orchestration_jobs job
         JOIN orchestration_job_attempts attempt
           ON attempt.orchestration_job_id = job.orchestration_job_id
          AND attempt.outcome = 'running'
         LEFT JOIN source_acquisition_schedules schedule
           ON schedule.source_acquisition_schedule_id = job.source_acquisition_schedule_id
         CROSS JOIN parameters
         WHERE job.status = 'running'
           AND job.lease_expires_at <= parameters.cycle_at
         ORDER BY job.lease_expires_at, job.orchestration_job_id
         FOR UPDATE OF job SKIP LOCKED
         LIMIT $2
       ),
       prepared AS MATERIALIZED (
         SELECT
           expired.*,
           expired.attempt_count < expired.max_attempts AS may_retry,
           expired.cycle_at + make_interval(
             secs => LEAST(
               expired.maximum_retry_delay_ms,
               expired.base_retry_delay_ms
                 * power(2, GREATEST(0, expired.attempt_count - 1))
             ) / 1000.0
           ) AS retry_at,
           jsonb_build_object(
             'type', 'WorkerLeaseExpired',
             'retryable', true
           ) AS summary
         FROM expired
       ),
       updated_ingestion AS (
         UPDATE ingestion_jobs ingestion
         SET status = 'failed',
             completed_at = prepared.cycle_at,
             error_summary = prepared.summary
         FROM prepared
         WHERE ingestion.orchestration_job_attempt_id =
             prepared.orchestration_job_attempt_id
           AND ingestion.status = 'running'
         RETURNING ingestion.orchestration_job_attempt_id
       ),
       updated_attempts AS (
         UPDATE orchestration_job_attempts attempt
         SET outcome = 'abandoned',
             completed_at = prepared.cycle_at,
             retryable = true,
             error_summary = prepared.summary
         FROM prepared
         WHERE attempt.orchestration_job_attempt_id =
             prepared.orchestration_job_attempt_id
           AND attempt.outcome = 'running'
         RETURNING attempt.orchestration_job_attempt_id
       ),
       updated_jobs AS (
         UPDATE orchestration_jobs job
         SET status = CASE
               WHEN prepared.may_retry THEN 'retry_scheduled'
               ELSE 'dead_lettered'
             END,
             available_at = CASE
               WHEN prepared.may_retry THEN prepared.retry_at
               ELSE prepared.cycle_at
             END,
             dispatch_recovery_count = CASE WHEN prepared.may_retry THEN 0 ELSE
               job.dispatch_recovery_count END,
             last_dispatched_at = CASE WHEN prepared.may_retry THEN NULL ELSE
               job.last_dispatched_at END,
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error_summary = prepared.summary,
             last_error_retryable = true,
             completed_at = CASE WHEN prepared.may_retry THEN NULL ELSE prepared.cycle_at END,
             updated_at = clock_timestamp()
         FROM prepared
         WHERE job.orchestration_job_id = prepared.orchestration_job_id
         RETURNING
           job.orchestration_job_id,
           job.status,
           job.available_at
       ),
       inserted_outbox AS (
         INSERT INTO orchestration_outbox (
           orchestration_job_id, message_type, available_at
         )
         SELECT
           orchestration_job_id,
           CASE
             WHEN status = 'retry_scheduled' THEN 'acquisition.run'
             ELSE 'acquisition.dead'
           END,
           available_at
         FROM updated_jobs
         RETURNING orchestration_job_id
       )
       SELECT count(*)::integer AS recovered_count
       FROM inserted_outbox;`,
      [now, input.limit],
    );
    return result.rows[0]?.recovered_count ?? 0;
  }

  async recoverStaleOutbox(now?: string): Promise<number> {
    const timestamp = now ? parseTimestamp(now, 'Outbox recovery time').toISOString() : null;
    const result = await this.pool.query(
      `UPDATE orchestration_outbox
       SET status = 'pending',
           lock_owner = NULL,
           lock_expires_at = NULL,
           last_error = 'OutboxLeaseExpired'
       WHERE status = 'publishing'
         AND lock_expires_at <= COALESCE($1::timestamptz, clock_timestamp());`,
      [timestamp],
    );
    return result.rowCount ?? 0;
  }

  async recoverUndispatchedJobs(input: {
    now?: string;
    limit: number;
    visibilityTimeoutSeconds: number;
  }): Promise<number> {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 1_000) {
      throw new RangeError('Undispatched recovery limit must be an integer between 1 and 1000');
    }
    if (
      !Number.isInteger(input.visibilityTimeoutSeconds) ||
      input.visibilityTimeoutSeconds < 30 ||
      input.visibilityTimeoutSeconds > 3_600
    ) {
      throw new RangeError('Dispatch visibility timeout must be between 30 and 3600 seconds');
    }
    const now = input.now
      ? parseTimestamp(input.now, 'Undispatched recovery time').toISOString()
      : null;
    const result = await this.pool.query<{ handled_count: number }>(
      `WITH parameters AS MATERIALIZED (
         SELECT COALESCE($1::timestamptz, clock_timestamp()) AS cycle_at
       ),
       recoverable AS MATERIALIZED (
         SELECT
           job.orchestration_job_id,
           job.dispatch_recovery_count,
           parameters.cycle_at
         FROM orchestration_jobs job
         CROSS JOIN parameters
         WHERE job.status IN ('queued', 'retry_scheduled')
           AND job.available_at <= parameters.cycle_at
           AND (
             job.last_dispatched_at IS NULL
             OR job.last_dispatched_at <=
               parameters.cycle_at - make_interval(secs => $3)
           )
           AND NOT EXISTS (
             SELECT 1
             FROM orchestration_outbox outbox
             WHERE outbox.orchestration_job_id = job.orchestration_job_id
               AND outbox.message_type = 'acquisition.run'
               AND outbox.status IN ('pending', 'publishing')
           )
         ORDER BY job.available_at, job.orchestration_job_id
         FOR UPDATE OF job SKIP LOCKED
         LIMIT $2
       ),
       retried AS (
         UPDATE orchestration_jobs job
         SET dispatch_recovery_count = job.dispatch_recovery_count + 1,
             last_dispatched_at = recoverable.cycle_at,
             updated_at = clock_timestamp()
         FROM recoverable
         WHERE job.orchestration_job_id = recoverable.orchestration_job_id
           AND recoverable.dispatch_recovery_count < 3
         RETURNING job.orchestration_job_id, recoverable.cycle_at
       ),
       exhausted AS (
         UPDATE orchestration_jobs job
         SET status = 'dead_lettered',
             completed_at = recoverable.cycle_at,
             last_error_summary = jsonb_build_object(
               'type', 'BrokerDeliveryExhausted',
               'retryable', false
             ),
             last_error_retryable = false,
             updated_at = clock_timestamp()
         FROM recoverable
         WHERE job.orchestration_job_id = recoverable.orchestration_job_id
           AND recoverable.dispatch_recovery_count >= 3
         RETURNING job.orchestration_job_id, recoverable.cycle_at
       ),
       inserted_retry_outbox AS (
         INSERT INTO orchestration_outbox (
           orchestration_job_id, message_type, available_at, last_error
         )
         SELECT
           orchestration_job_id,
           'acquisition.run',
           cycle_at,
           'MissingBrokerDelivery'
         FROM retried
         RETURNING orchestration_job_id
       ),
       inserted_dead_outbox AS (
         INSERT INTO orchestration_outbox (
           orchestration_job_id, message_type, available_at, last_error
         )
         SELECT
           orchestration_job_id,
           'acquisition.dead',
           cycle_at,
           'BrokerDeliveryExhausted'
         FROM exhausted
         RETURNING orchestration_job_id
       )
       SELECT (
         (SELECT count(*) FROM inserted_retry_outbox)
         + (SELECT count(*) FROM inserted_dead_outbox)
       )::integer AS handled_count;`,
      [now, input.limit, input.visibilityTimeoutSeconds],
    );
    return result.rows[0]?.handled_count ?? 0;
  }
}

function parseTimestamp(value: Date | string, label: string): Date {
  const timestamp = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    throw new TypeError(`${label} must be a valid timestamp`);
  }
  return timestamp;
}

export class LeaseLostError extends Error {
  constructor(jobId: string) {
    super(`Worker no longer owns the lease for orchestration job ${jobId}`);
    this.name = 'LeaseLostError';
  }
}

const jobProjection = `SELECT
  orchestration_job_id, source_acquisition_schedule_id, data_source_id,
  stream_name, job_type, status, scheduled_for, window_start, window_end,
  available_at, attempt_count, max_attempts, lease_owner, lease_expires_at,
  correlation_id
FROM orchestration_jobs`;

function mapJob(row: JobRow, attemptId: string | null = null): OrchestrationJob {
  return {
    jobId: row.orchestration_job_id,
    attemptId,
    scheduleId: row.source_acquisition_schedule_id,
    dataSourceId: row.data_source_id,
    streamName: row.stream_name,
    jobType: row.job_type,
    status: row.status,
    scheduledFor: toIso(row.scheduled_for),
    window:
      row.window_start && row.window_end
        ? { start: toIso(row.window_start), end: toIso(row.window_end) }
        : null,
    availableAt: toIso(row.available_at),
    attemptCount: Number(row.attempt_count),
    maxAttempts: Number(row.max_attempts),
    leaseOwner: row.lease_owner,
    leaseExpiresAt: row.lease_expires_at ? toIso(row.lease_expires_at) : null,
    correlationId: row.correlation_id,
  };
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
