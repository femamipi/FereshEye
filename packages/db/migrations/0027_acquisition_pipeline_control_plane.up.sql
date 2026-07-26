BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM ingestion_jobs
    WHERE status NOT IN ('queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled')
       OR (status IN ('queued', 'running') AND completed_at IS NOT NULL)
       OR (status IN ('succeeded', 'partial', 'failed', 'cancelled') AND completed_at IS NULL)
  ) THEN
    RAISE EXCEPTION 'ingestion_jobs contains rows incompatible with the acquisition status lifecycle';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM raw_source_records
    WHERE processing_status NOT IN ('pending', 'processing', 'processed', 'failed', 'quarantined')
  ) THEN
    RAISE EXCEPTION 'raw_source_records contains unsupported processing_status values';
  END IF;
END;
$$;

ALTER TABLE ingestion_jobs
  ADD CONSTRAINT chk_ingestion_jobs_status
    CHECK (status IN ('queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled')),
  ADD CONSTRAINT chk_ingestion_jobs_completion
    CHECK (
      (status IN ('queued', 'running') AND completed_at IS NULL)
      OR
      (status IN ('succeeded', 'partial', 'failed', 'cancelled') AND completed_at IS NOT NULL)
    );

ALTER TABLE raw_source_records
  ADD CONSTRAINT chk_raw_source_records_processing_status
    CHECK (processing_status IN ('pending', 'processing', 'processed', 'failed', 'quarantined')),
  ADD CONSTRAINT chk_raw_source_records_hash_format
    CHECK (source_record_hash ~ '^[0-9a-f]{64}$');

CREATE TABLE source_acquisition_configs (
  source_acquisition_config_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_source_id uuid NOT NULL UNIQUE REFERENCES data_sources(data_source_id),
  connector_type text NOT NULL
    CHECK (connector_type IN ('arcgis_feature_service', 'socrata', 'licensed_json')),
  base_url text NOT NULL CHECK (base_url ~ '^https://'),
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(configuration) = 'object')
    CHECK (NOT configuration ?| ARRAY[
      'password', 'secret', 'token', 'api_key', 'apiKey', 'authorization', 'credential'
    ]),
  credential_secret_ref text,
  approval_status text NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'suspended', 'rejected')),
  approved_by text,
  approved_at timestamptz,
  enabled boolean NOT NULL DEFAULT false,
  rate_limit_per_minute integer NOT NULL DEFAULT 60
    CHECK (rate_limit_per_minute BETWEEN 1 AND 6000),
  request_timeout_ms integer NOT NULL DEFAULT 30000
    CHECK (request_timeout_ms BETWEEN 100 AND 120000),
  max_response_bytes integer NOT NULL DEFAULT 10485760
    CHECK (max_response_bytes BETWEEN 1024 AND 104857600),
  max_pages_per_run integer NOT NULL DEFAULT 100
    CHECK (max_pages_per_run BETWEEN 1 AND 10000),
  max_records_per_run integer NOT NULL DEFAULT 100000
    CHECK (max_records_per_run BETWEEN 1 AND 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_source_acquisition_approval
    CHECK (
      (approval_status = 'approved' AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
      OR
      (approval_status <> 'approved' AND NOT enabled)
    ),
  CONSTRAINT chk_source_acquisition_licensed_credential
    CHECK (connector_type <> 'licensed_json' OR credential_secret_ref IS NOT NULL)
);

CREATE INDEX idx_source_acquisition_configs_enabled
  ON source_acquisition_configs(connector_type, data_source_id)
  WHERE enabled AND approval_status = 'approved';

CREATE TABLE source_acquisition_checkpoints (
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id),
  stream_name text NOT NULL CHECK (stream_name ~ '^[a-z][a-z0-9_.-]{0,99}$'),
  cursor jsonb NOT NULL,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  last_ingestion_job_id uuid REFERENCES ingestion_jobs(ingestion_job_id),
  last_record_observed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (data_source_id, stream_name)
);

CREATE INDEX idx_source_acquisition_checkpoints_updated
  ON source_acquisition_checkpoints(updated_at);

CREATE TABLE source_record_deduplication (
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id),
  source_record_hash char(64) NOT NULL
    CHECK (source_record_hash ~ '^[0-9a-f]{64}$'),
  raw_record_id uuid NOT NULL,
  raw_record_ingested_at timestamptz NOT NULL,
  source_record_key text,
  first_ingested_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  seen_count bigint NOT NULL DEFAULT 1 CHECK (seen_count > 0),
  PRIMARY KEY (data_source_id, source_record_hash),
  CHECK (last_seen_at >= first_ingested_at)
);

CREATE INDEX idx_source_record_deduplication_last_seen
  ON source_record_deduplication(last_seen_at);
CREATE INDEX idx_source_record_deduplication_source_key
  ON source_record_deduplication(data_source_id, source_record_key)
  WHERE source_record_key IS NOT NULL;

CREATE OR REPLACE FUNCTION reject_raw_source_record_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'raw source records are immutable';
END;
$$;

CREATE TRIGGER raw_source_records_immutable
  BEFORE UPDATE ON raw_source_records
  FOR EACH ROW EXECUTE FUNCTION reject_raw_source_record_update();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_ingestion') THEN
    CREATE ROLE eagleeye_ingestion
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO eagleeye_ingestion;
GRANT SELECT ON TABLE data_sources, source_acquisition_configs TO eagleeye_ingestion;
GRANT SELECT, INSERT, UPDATE ON TABLE
  ingestion_jobs,
  source_acquisition_checkpoints,
  source_record_deduplication
TO eagleeye_ingestion;
GRANT INSERT ON TABLE raw_source_records TO eagleeye_ingestion;

COMMIT;
