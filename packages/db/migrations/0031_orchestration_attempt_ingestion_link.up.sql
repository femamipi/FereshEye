BEGIN;

ALTER TABLE ingestion_jobs
  DROP CONSTRAINT ingestion_jobs_orchestration_job_id_key,
  ADD COLUMN orchestration_job_attempt_id uuid UNIQUE
    REFERENCES orchestration_job_attempts(orchestration_job_attempt_id);

CREATE INDEX idx_ingestion_jobs_orchestration_job
  ON ingestion_jobs(orchestration_job_id, started_at DESC)
  WHERE orchestration_job_id IS NOT NULL;

COMMIT;
