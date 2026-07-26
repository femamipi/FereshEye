BEGIN;

CREATE TABLE source_acquisition_schedules (
  source_acquisition_schedule_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id) ON DELETE CASCADE,
  stream_name text NOT NULL CHECK (stream_name ~ '^[a-z][a-z0-9_.-]{0,99}$'),
  enabled boolean NOT NULL DEFAULT true,
  interval_seconds integer NOT NULL CHECK (interval_seconds BETWEEN 60 AND 604800),
  initial_lookback_seconds integer NOT NULL DEFAULT 86400
    CHECK (initial_lookback_seconds BETWEEN 60 AND 31536000),
  overlap_seconds integer NOT NULL DEFAULT 300
    CHECK (overlap_seconds BETWEEN 0 AND 86400),
  next_run_at timestamptz NOT NULL,
  last_window_end timestamptz,
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  base_retry_delay_ms integer NOT NULL DEFAULT 30000
    CHECK (base_retry_delay_ms BETWEEN 1000 AND 3600000),
  maximum_retry_delay_ms integer NOT NULL DEFAULT 3600000
    CHECK (maximum_retry_delay_ms BETWEEN 1000 AND 86400000),
  lease_duration_seconds integer NOT NULL DEFAULT 300
    CHECK (lease_duration_seconds BETWEEN 30 AND 3600),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (data_source_id, stream_name),
  CHECK (maximum_retry_delay_ms >= base_retry_delay_ms)
);

CREATE INDEX idx_source_acquisition_schedules_due
  ON source_acquisition_schedules(next_run_at, source_acquisition_schedule_id)
  WHERE enabled;

CREATE TABLE orchestration_jobs (
  orchestration_job_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_acquisition_schedule_id uuid
    REFERENCES source_acquisition_schedules(source_acquisition_schedule_id),
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id),
  stream_name text NOT NULL CHECK (stream_name ~ '^[a-z][a-z0-9_.-]{0,99}$'),
  job_type text NOT NULL DEFAULT 'incremental'
    CHECK (job_type ~ '^[a-z][a-z0-9_.-]{0,49}$'),
  status text NOT NULL
    CHECK (status IN (
      'queued', 'running', 'retry_scheduled', 'succeeded', 'dead_lettered', 'cancelled'
    )),
  scheduled_for timestamptz NOT NULL,
  window_start timestamptz,
  window_end timestamptz,
  available_at timestamptz NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 20),
  lease_owner text CHECK (lease_owner ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  lease_expires_at timestamptz,
  correlation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  last_error_summary jsonb,
  last_error_retryable boolean,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (attempt_count <= max_attempts),
  CHECK (
    (window_start IS NULL AND window_end IS NULL)
    OR
    (window_start IS NOT NULL AND window_end IS NOT NULL AND window_start < window_end)
  ),
  CHECK (
    (status = 'running' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR
    (status <> 'running' AND lease_owner IS NULL AND lease_expires_at IS NULL)
  ),
  CHECK (
    (status IN ('succeeded', 'dead_lettered', 'cancelled') AND completed_at IS NOT NULL)
    OR
    (status IN ('queued', 'running', 'retry_scheduled') AND completed_at IS NULL)
  )
);

CREATE UNIQUE INDEX uq_orchestration_jobs_schedule_occurrence
  ON orchestration_jobs(source_acquisition_schedule_id, scheduled_for)
  WHERE source_acquisition_schedule_id IS NOT NULL;
CREATE INDEX idx_orchestration_jobs_dispatch
  ON orchestration_jobs(available_at, orchestration_job_id)
  WHERE status IN ('queued', 'retry_scheduled');
CREATE INDEX idx_orchestration_jobs_expired_lease
  ON orchestration_jobs(lease_expires_at, orchestration_job_id)
  WHERE status = 'running';
CREATE INDEX idx_orchestration_jobs_source
  ON orchestration_jobs(data_source_id, stream_name, created_at DESC);

CREATE TABLE orchestration_job_attempts (
  orchestration_job_attempt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  orchestration_job_id uuid NOT NULL
    REFERENCES orchestration_jobs(orchestration_job_id) ON DELETE CASCADE,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  worker_id text NOT NULL CHECK (worker_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  outcome text NOT NULL
    CHECK (outcome IN (
      'running', 'succeeded', 'retry_scheduled', 'dead_lettered', 'cancelled', 'abandoned'
    )),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  retryable boolean,
  error_summary jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (orchestration_job_id, attempt_number),
  CHECK (
    (outcome = 'running' AND completed_at IS NULL)
    OR
    (outcome <> 'running' AND completed_at IS NOT NULL)
  )
);

CREATE INDEX idx_orchestration_job_attempts_job
  ON orchestration_job_attempts(orchestration_job_id, attempt_number DESC);

CREATE TABLE orchestration_outbox (
  orchestration_outbox_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  orchestration_job_id uuid NOT NULL
    REFERENCES orchestration_jobs(orchestration_job_id) ON DELETE CASCADE,
  message_type text NOT NULL CHECK (message_type IN ('acquisition.run', 'acquisition.dead')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'publishing', 'published')),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lock_owner text CHECK (lock_owner ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  lock_expires_at timestamptz,
  publish_attempts integer NOT NULL DEFAULT 0 CHECK (publish_attempts >= 0),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CHECK (
    (status = 'pending' AND lock_owner IS NULL AND lock_expires_at IS NULL AND published_at IS NULL)
    OR
    (status = 'publishing' AND lock_owner IS NOT NULL AND lock_expires_at IS NOT NULL AND published_at IS NULL)
    OR
    (status = 'published' AND lock_owner IS NULL AND lock_expires_at IS NULL AND published_at IS NOT NULL)
  )
);

CREATE INDEX idx_orchestration_outbox_pending
  ON orchestration_outbox(available_at, orchestration_outbox_id)
  WHERE status = 'pending';
CREATE INDEX idx_orchestration_outbox_stale
  ON orchestration_outbox(lock_expires_at, orchestration_outbox_id)
  WHERE status = 'publishing';

ALTER TABLE ingestion_jobs
  ADD COLUMN orchestration_job_id uuid UNIQUE
    REFERENCES orchestration_jobs(orchestration_job_id);

GRANT SELECT ON TABLE
  source_acquisition_schedules,
  orchestration_jobs,
  orchestration_job_attempts,
  orchestration_outbox
TO eagleeye_ingestion;

GRANT INSERT ON TABLE
  orchestration_jobs,
  orchestration_job_attempts,
  orchestration_outbox
TO eagleeye_ingestion;

GRANT UPDATE (next_run_at, last_window_end, updated_at)
  ON source_acquisition_schedules TO eagleeye_ingestion;

GRANT UPDATE (
  status,
  available_at,
  attempt_count,
  lease_owner,
  lease_expires_at,
  last_error_summary,
  last_error_retryable,
  completed_at,
  updated_at
) ON orchestration_jobs TO eagleeye_ingestion;

GRANT UPDATE (
  outcome,
  completed_at,
  retryable,
  error_summary
) ON orchestration_job_attempts TO eagleeye_ingestion;

GRANT UPDATE (
  status,
  available_at,
  lock_owner,
  lock_expires_at,
  publish_attempts,
  last_error,
  published_at
) ON orchestration_outbox TO eagleeye_ingestion;

COMMIT;
