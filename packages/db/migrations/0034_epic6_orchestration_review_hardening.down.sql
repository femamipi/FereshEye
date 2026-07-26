BEGIN;

REVOKE EXECUTE ON FUNCTION replay_orchestration_dead_letter(uuid, integer, text, timestamptz)
  FROM eagleeye_orchestration_operator;
REVOKE EXECUTE ON FUNCTION purge_published_orchestration_outbox(integer, integer)
  FROM eagleeye_ingestion;
DROP FUNCTION purge_published_orchestration_outbox(integer, integer);
DROP FUNCTION replay_orchestration_dead_letter(uuid, integer, text, timestamptz);

REVOKE USAGE ON SCHEMA public FROM eagleeye_orchestration_operator;
DROP ROLE IF EXISTS eagleeye_orchestration_operator;

GRANT INSERT ON TABLE orchestration_job_replays TO eagleeye_ingestion;
GRANT UPDATE (max_attempts) ON orchestration_jobs TO eagleeye_ingestion;
REVOKE UPDATE (dispatch_recovery_count, last_dispatched_at)
  ON orchestration_jobs FROM eagleeye_ingestion;

ALTER TABLE orchestration_job_replays
  DROP CONSTRAINT orchestration_job_replays_orchestration_job_id_fkey,
  ADD CONSTRAINT orchestration_job_replays_orchestration_job_id_fkey
    FOREIGN KEY (orchestration_job_id)
    REFERENCES orchestration_jobs(orchestration_job_id)
    ON DELETE CASCADE;

DROP INDEX idx_orchestration_outbox_published_retention;
DROP INDEX idx_orchestration_jobs_dispatch_recovery;

ALTER TABLE orchestration_jobs
  DROP COLUMN last_dispatched_at,
  DROP COLUMN dispatch_recovery_count;

COMMIT;
