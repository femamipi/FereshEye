BEGIN;

CREATE INDEX idx_raw_source_records_ingestion_job_page
  ON raw_source_records(ingestion_job_id, ingested_at, raw_record_id);

COMMIT;
