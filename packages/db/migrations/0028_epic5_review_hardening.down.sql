BEGIN;

REVOKE ALL PRIVILEGES ON TABLE source_acquisition_rate_limits FROM eagleeye_ingestion;
DROP TABLE source_acquisition_rate_limits;

REVOKE UPDATE (
  status,
  completed_at,
  records_read,
  records_inserted,
  records_updated,
  records_duplicate,
  records_failed,
  error_summary,
  source_snapshot_uri
) ON ingestion_jobs FROM eagleeye_ingestion;
REVOKE UPDATE (
  cursor,
  version,
  last_ingestion_job_id,
  last_record_observed_at,
  updated_at
) ON source_acquisition_checkpoints FROM eagleeye_ingestion;
REVOKE UPDATE (
  source_record_key,
  last_seen_at,
  seen_count
) ON source_record_deduplication FROM eagleeye_ingestion;

GRANT UPDATE ON TABLE
  ingestion_jobs,
  source_acquisition_checkpoints,
  source_record_deduplication
TO eagleeye_ingestion;

DROP INDEX IF EXISTS idx_raw_source_records_observed;

ALTER TABLE raw_source_records
  DROP CONSTRAINT IF EXISTS chk_raw_source_records_new_provenance,
  DROP COLUMN IF EXISTS license_snapshot,
  DROP COLUMN IF EXISTS source_metadata,
  DROP COLUMN IF EXISTS source_observed_at;

ALTER TABLE ingestion_jobs
  DROP COLUMN IF EXISTS records_duplicate;

ALTER TABLE source_acquisition_configs
  DROP CONSTRAINT IF EXISTS chk_source_acquisition_credential_ref,
  DROP CONSTRAINT IF EXISTS chk_source_acquisition_arcgis_path,
  DROP CONSTRAINT IF EXISTS chk_source_acquisition_base_url,
  DROP CONSTRAINT IF EXISTS chk_source_acquisition_no_nested_secrets;

DROP FUNCTION IF EXISTS jsonb_contains_sensitive_key(jsonb);

CREATE OR REPLACE FUNCTION reject_raw_source_record_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'raw source records are immutable';
END;
$$;

COMMIT;
