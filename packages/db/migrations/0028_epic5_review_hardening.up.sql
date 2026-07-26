BEGIN;

CREATE OR REPLACE FUNCTION jsonb_contains_sensitive_key(document jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
DECLARE
  entry record;
  normalized_key text;
BEGIN
  IF jsonb_typeof(document) = 'object' THEN
    FOR entry IN SELECT key, value FROM jsonb_each(document)
    LOOP
      normalized_key := lower(regexp_replace(entry.key, '[^a-z]', '', 'g'));
      IF normalized_key = ANY (
        ARRAY['apikey', 'authorization', 'credential', 'password', 'secret', 'token']
      ) THEN
        RETURN true;
      END IF;
      IF jsonb_contains_sensitive_key(entry.value) THEN
        RETURN true;
      END IF;
    END LOOP;
  ELSIF jsonb_typeof(document) = 'array' THEN
    FOR entry IN SELECT value FROM jsonb_array_elements(document)
    LOOP
      IF jsonb_contains_sensitive_key(entry.value) THEN
        RETURN true;
      END IF;
    END LOOP;
  END IF;

  RETURN false;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM source_acquisition_configs
    WHERE jsonb_contains_sensitive_key(configuration)
       OR base_url ~ '[?#]'
       OR (connector_type = 'arcgis_feature_service' AND right(base_url, 1) <> '/')
       OR (connector_type = 'licensed_json' AND btrim(credential_secret_ref) = '')
  ) THEN
    RAISE EXCEPTION 'Existing acquisition configuration violates Epic 5 security constraints';
  END IF;
END;
$$;

ALTER TABLE source_acquisition_configs
  ADD CONSTRAINT chk_source_acquisition_no_nested_secrets
    CHECK (NOT jsonb_contains_sensitive_key(configuration)),
  ADD CONSTRAINT chk_source_acquisition_base_url
    CHECK (
      base_url ~ '^https://'
      AND base_url !~ '[?#]'
      AND base_url !~ '^https://[^/]*@'
    ),
  ADD CONSTRAINT chk_source_acquisition_arcgis_path
    CHECK (connector_type <> 'arcgis_feature_service' OR right(base_url, 1) = '/'),
  ADD CONSTRAINT chk_source_acquisition_credential_ref
    CHECK (credential_secret_ref IS NULL OR btrim(credential_secret_ref) <> '');

ALTER TABLE ingestion_jobs
  ADD COLUMN records_duplicate bigint NOT NULL DEFAULT 0
    CHECK (records_duplicate >= 0);

ALTER TABLE raw_source_records
  ADD COLUMN source_observed_at timestamptz,
  ADD COLUMN source_metadata jsonb,
  ADD COLUMN license_snapshot jsonb,
  ADD CONSTRAINT chk_raw_source_records_new_provenance
    CHECK (
      source_observed_at IS NOT NULL
      AND source_metadata IS NOT NULL
      AND jsonb_typeof(source_metadata) = 'object'
      AND license_snapshot IS NOT NULL
      AND jsonb_typeof(license_snapshot) = 'object'
      AND license_snapshot ? 'type'
      AND license_snapshot ? 'redistributionAllowed'
      AND license_snapshot ? 'commercialUseAllowed'
    ) NOT VALID;

CREATE INDEX idx_raw_source_records_observed
  ON raw_source_records(data_source_id, source_observed_at DESC);

CREATE OR REPLACE FUNCTION reject_raw_source_record_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.raw_record_id IS DISTINCT FROM NEW.raw_record_id
     OR OLD.data_source_id IS DISTINCT FROM NEW.data_source_id
     OR OLD.ingestion_job_id IS DISTINCT FROM NEW.ingestion_job_id
     OR OLD.source_record_key IS DISTINCT FROM NEW.source_record_key
     OR OLD.source_record_hash IS DISTINCT FROM NEW.source_record_hash
     OR OLD.record_type IS DISTINCT FROM NEW.record_type
     OR OLD.raw_payload IS DISTINCT FROM NEW.raw_payload
     OR OLD.file_uri IS DISTINCT FROM NEW.file_uri
     OR OLD.ingested_at IS DISTINCT FROM NEW.ingested_at
     OR OLD.source_observed_at IS DISTINCT FROM NEW.source_observed_at
     OR OLD.source_metadata IS DISTINCT FROM NEW.source_metadata
     OR OLD.license_snapshot IS DISTINCT FROM NEW.license_snapshot
  THEN
    RAISE EXCEPTION 'raw source evidence is immutable';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TABLE source_acquisition_rate_limits (
  data_source_id uuid PRIMARY KEY REFERENCES data_sources(data_source_id) ON DELETE CASCADE,
  next_request_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE UPDATE ON TABLE
  ingestion_jobs,
  source_acquisition_checkpoints,
  source_record_deduplication
FROM eagleeye_ingestion;

GRANT UPDATE (
  status,
  completed_at,
  records_read,
  records_inserted,
  records_updated,
  records_duplicate,
  records_failed,
  error_summary,
  source_snapshot_uri
) ON ingestion_jobs TO eagleeye_ingestion;

GRANT UPDATE (
  cursor,
  version,
  last_ingestion_job_id,
  last_record_observed_at,
  updated_at
) ON source_acquisition_checkpoints TO eagleeye_ingestion;

GRANT UPDATE (
  source_record_key,
  last_seen_at,
  seen_count
) ON source_record_deduplication TO eagleeye_ingestion;

GRANT SELECT, INSERT ON TABLE source_acquisition_rate_limits TO eagleeye_ingestion;
GRANT UPDATE (next_request_at, updated_at)
  ON source_acquisition_rate_limits TO eagleeye_ingestion;

COMMIT;
