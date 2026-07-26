BEGIN;

DROP INDEX IF EXISTS idx_ingestion_jobs_orchestration_job;

ALTER TABLE ingestion_jobs
  DROP COLUMN IF EXISTS orchestration_job_attempt_id,
  ADD CONSTRAINT ingestion_jobs_orchestration_job_id_key UNIQUE (orchestration_job_id);

COMMIT;
