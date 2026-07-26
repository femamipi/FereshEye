BEGIN;

REVOKE ALL PRIVILEGES ON TABLE
  data_sources,
  source_acquisition_configs,
  ingestion_jobs,
  source_acquisition_checkpoints,
  source_record_deduplication,
  raw_source_records
FROM eagleeye_ingestion;
REVOKE USAGE ON SCHEMA public FROM eagleeye_ingestion;

DROP TRIGGER IF EXISTS raw_source_records_immutable ON raw_source_records;
DROP FUNCTION IF EXISTS reject_raw_source_record_update();
DROP TABLE IF EXISTS source_record_deduplication;
DROP TABLE IF EXISTS source_acquisition_checkpoints;
DROP TABLE IF EXISTS source_acquisition_configs;

ALTER TABLE raw_source_records
  DROP CONSTRAINT IF EXISTS chk_raw_source_records_hash_format,
  DROP CONSTRAINT IF EXISTS chk_raw_source_records_processing_status;
ALTER TABLE ingestion_jobs
  DROP CONSTRAINT IF EXISTS chk_ingestion_jobs_completion,
  DROP CONSTRAINT IF EXISTS chk_ingestion_jobs_status;

DROP ROLE IF EXISTS eagleeye_ingestion;

COMMIT;
