CREATE TABLE states (
  state_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_code char(2) NOT NULL UNIQUE,
  state_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE counties (
  county_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_id uuid NOT NULL REFERENCES states(state_id),
  county_name text NOT NULL,
  fips_code varchar(10) NOT NULL UNIQUE,
  geometry geometry(MultiPolygon, 4326),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE municipalities (
  municipality_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  county_id uuid NOT NULL REFERENCES counties(county_id),
  name text NOT NULL,
  municipality_type text,
  geometry geometry(MultiPolygon, 4326),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE data_sources (
  data_source_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_name text NOT NULL,
  source_type text NOT NULL,
  provider_name text,
  jurisdiction_level text,
  state_id uuid REFERENCES states(state_id),
  county_id uuid REFERENCES counties(county_id),
  access_method text,
  license_type text NOT NULL,
  redistribution_allowed boolean NOT NULL DEFAULT false,
  commercial_use_allowed boolean NOT NULL DEFAULT false,
  refresh_frequency interval,
  terms_url text,
  status text NOT NULL CHECK (status IN ('active', 'inactive', 'paused', 'failed', 'deprecated')),
  last_success_at timestamptz,
  last_failure_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ingestion_jobs (
  ingestion_job_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id),
  job_type text NOT NULL,
  status text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  records_read bigint NOT NULL DEFAULT 0 CHECK (records_read >= 0),
  records_inserted bigint NOT NULL DEFAULT 0 CHECK (records_inserted >= 0),
  records_updated bigint NOT NULL DEFAULT 0 CHECK (records_updated >= 0),
  records_failed bigint NOT NULL DEFAULT 0 CHECK (records_failed >= 0),
  error_summary jsonb,
  source_snapshot_uri text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE raw_source_records (
  raw_record_id uuid NOT NULL DEFAULT gen_random_uuid(),
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id),
  ingestion_job_id uuid NOT NULL REFERENCES ingestion_jobs(ingestion_job_id),
  source_record_key text,
  source_record_hash text NOT NULL,
  record_type text NOT NULL,
  raw_payload jsonb NOT NULL,
  file_uri text,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processing_status text NOT NULL,
  error_detail jsonb,
  PRIMARY KEY (raw_record_id, ingested_at),
  UNIQUE (data_source_id, source_record_hash, ingested_at)
) PARTITION BY RANGE (ingested_at);

CREATE INDEX idx_counties_state_name ON counties(state_id, county_name);
CREATE INDEX idx_counties_geometry ON counties USING gist(geometry);
CREATE INDEX idx_municipalities_county_name ON municipalities(county_id, name);
CREATE INDEX idx_municipalities_geometry ON municipalities USING gist(geometry);
CREATE INDEX idx_data_sources_type_status ON data_sources(source_type, status);
CREATE INDEX idx_data_sources_jurisdiction ON data_sources(state_id, county_id);
CREATE INDEX idx_ingestion_jobs_source_started ON ingestion_jobs(data_source_id, started_at DESC);
CREATE INDEX idx_ingestion_jobs_status_started ON ingestion_jobs(status, started_at DESC);
CREATE INDEX idx_raw_source_records_source_key ON raw_source_records(data_source_id, source_record_key);
CREATE INDEX idx_raw_source_records_type_ingested ON raw_source_records(record_type, ingested_at DESC);
CREATE INDEX idx_raw_source_records_status ON raw_source_records(processing_status);
CREATE INDEX idx_raw_source_records_payload ON raw_source_records USING gin(raw_payload jsonb_path_ops);
