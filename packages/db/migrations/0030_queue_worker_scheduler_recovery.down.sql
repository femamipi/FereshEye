BEGIN;

ALTER TABLE ingestion_jobs
  DROP COLUMN IF EXISTS orchestration_job_id;

DROP TABLE IF EXISTS orchestration_outbox;
DROP TABLE IF EXISTS orchestration_job_attempts;
DROP TABLE IF EXISTS orchestration_jobs;
DROP TABLE IF EXISTS source_acquisition_schedules;

COMMIT;
