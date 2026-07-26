BEGIN;

CREATE TABLE orchestration_job_replays (
  orchestration_job_replay_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  orchestration_job_id uuid NOT NULL
    REFERENCES orchestration_jobs(orchestration_job_id) ON DELETE CASCADE,
  requested_by text NOT NULL CHECK (requested_by ~ '^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,254}$'),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 500),
  prior_attempt_count integer NOT NULL CHECK (prior_attempt_count > 0),
  additional_attempts integer NOT NULL CHECK (additional_attempts BETWEEN 1 AND 20),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX idx_orchestration_job_replays_job
  ON orchestration_job_replays(orchestration_job_id, requested_at DESC);

GRANT SELECT, INSERT ON TABLE orchestration_job_replays TO eagleeye_ingestion;
GRANT UPDATE (max_attempts) ON orchestration_jobs TO eagleeye_ingestion;

COMMIT;
