BEGIN;

REVOKE UPDATE (max_attempts) ON orchestration_jobs FROM eagleeye_ingestion;
DROP TABLE orchestration_job_replays;

COMMIT;
