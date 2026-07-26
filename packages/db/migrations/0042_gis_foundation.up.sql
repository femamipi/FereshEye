BEGIN;

ALTER TABLE properties
  ADD COLUMN canonical_coordinate_observed_at timestamptz,
  ADD COLUMN canonical_coordinate_method text
    CHECK (
      canonical_coordinate_method IS NULL
      OR canonical_coordinate_method IN ('source_coordinate', 'parcel_centroid', 'address_geocode')
    ),
  ADD CONSTRAINT chk_properties_spatial_pair
    CHECK ((geom IS NULL) = (geog IS NULL)),
  ADD CONSTRAINT chk_properties_geom_wgs84
    CHECK (
      geom IS NULL
      OR (ST_SRID(geom) = 4326 AND GeometryType(geom) = 'POINT' AND ST_IsValid(geom))
    );

CREATE TABLE property_coordinate_observations (
  property_coordinate_observation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  coordinate_method text NOT NULL
    CHECK (coordinate_method IN ('source_coordinate', 'parcel_centroid', 'address_geocode')),
  latitude numeric(10,7) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude numeric(10,7) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  geom geometry(Point, 4326) NOT NULL,
  geog geography(Point, 4326) NOT NULL,
  confidence_score numeric(5,4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  observed_at timestamptz NOT NULL,
  data_source_id uuid REFERENCES data_sources(data_source_id) ON DELETE RESTRICT,
  raw_record_id uuid,
  raw_record_ingested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (raw_record_id, raw_record_ingested_at)
    REFERENCES raw_source_records(raw_record_id, ingested_at) ON DELETE RESTRICT,
  CHECK (
    (raw_record_id IS NULL AND raw_record_ingested_at IS NULL)
    OR (raw_record_id IS NOT NULL AND raw_record_ingested_at IS NOT NULL)
  ),
  CHECK (ST_SRID(geom) = 4326 AND GeometryType(geom) = 'POINT' AND ST_IsValid(geom)),
  UNIQUE NULLS NOT DISTINCT (
    property_id,
    coordinate_method,
    observed_at,
    data_source_id,
    raw_record_id,
    raw_record_ingested_at
  )
);

CREATE INDEX idx_property_coordinate_observations_property_time
  ON property_coordinate_observations(property_id, observed_at DESC);
CREATE INDEX idx_property_coordinate_observations_geog
  ON property_coordinate_observations USING gist(geog);

CREATE TABLE spatial_enrichment_runs (
  spatial_enrichment_run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingestion_job_id uuid NOT NULL,
  data_source_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
  worker_id text NOT NULL CHECK (worker_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  lease_expires_at timestamptz NOT NULL,
  properties_read bigint NOT NULL DEFAULT 0 CHECK (properties_read >= 0),
  coordinates_updated bigint NOT NULL DEFAULT 0 CHECK (coordinates_updated >= 0),
  neighborhoods_assigned bigint NOT NULL DEFAULT 0 CHECK (neighborhoods_assigned >= 0),
  schools_assigned bigint NOT NULL DEFAULT 0 CHECK (schools_assigned >= 0),
  crime_statistics_updated bigint NOT NULL DEFAULT 0 CHECK (crime_statistics_updated >= 0),
  flood_risks_updated bigint NOT NULL DEFAULT 0 CHECK (flood_risks_updated >= 0),
  hazard_exposures_updated bigint NOT NULL DEFAULT 0 CHECK (hazard_exposures_updated >= 0),
  environmental_risks_updated bigint NOT NULL DEFAULT 0 CHECK (environmental_risks_updated >= 0),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  error_summary jsonb,
  UNIQUE (ingestion_job_id),
  FOREIGN KEY (ingestion_job_id, data_source_id)
    REFERENCES ingestion_jobs(ingestion_job_id, data_source_id) ON DELETE RESTRICT,
  CHECK (
    (status = 'running' AND completed_at IS NULL)
    OR (status <> 'running' AND completed_at IS NOT NULL)
  )
);

CREATE INDEX idx_spatial_enrichment_runs_status_lease
  ON spatial_enrichment_runs(status, lease_expires_at)
  WHERE status = 'running';

CREATE INDEX idx_property_neighborhoods_property
  ON property_neighborhoods(property_id, confidence_score DESC);
CREATE INDEX idx_property_school_assignments_property
  ON property_school_assignments(property_id, school_year, distance_miles);
CREATE UNIQUE INDEX uq_property_school_assignment
  ON property_school_assignments(property_id, school_id, school_year)
  NULLS NOT DISTINCT;
CREATE INDEX idx_property_crime_statistics_property_period
  ON property_crime_statistics(property_id, period_end DESC, radius_miles);
CREATE INDEX idx_property_environmental_risks_site
  ON property_environmental_risks(environmental_site_id)
  WHERE environmental_site_id IS NOT NULL;

ALTER TABLE neighborhoods
  ADD CONSTRAINT chk_neighborhoods_geometry_valid
  CHECK (ST_SRID(geometry) = 4326 AND ST_IsValid(geometry)) NOT VALID;
ALTER TABLE school_attendance_zones
  ADD CONSTRAINT chk_school_zones_geometry_valid
  CHECK (ST_SRID(geometry) = 4326 AND ST_IsValid(geometry)) NOT VALID;
ALTER TABLE flood_zones
  ADD CONSTRAINT chk_flood_zones_geometry_valid
  CHECK (ST_SRID(geometry) = 4326 AND ST_IsValid(geometry)) NOT VALID;
ALTER TABLE hazard_zones
  ADD CONSTRAINT chk_hazard_zones_geometry_valid
  CHECK (ST_SRID(geometry) = 4326 AND ST_IsValid(geometry)) NOT VALID;

ALTER TABLE neighborhoods VALIDATE CONSTRAINT chk_neighborhoods_geometry_valid;
ALTER TABLE school_attendance_zones VALIDATE CONSTRAINT chk_school_zones_geometry_valid;
ALTER TABLE flood_zones VALIDATE CONSTRAINT chk_flood_zones_geometry_valid;
ALTER TABLE hazard_zones VALIDATE CONSTRAINT chk_hazard_zones_geometry_valid;

CREATE OR REPLACE FUNCTION start_spatial_enrichment_run(
  requested_ingestion_job_id uuid,
  requested_data_source_id uuid,
  requested_worker_id text,
  requested_lease_seconds integer
)
RETURNS TABLE (
  spatial_enrichment_run_id uuid,
  status text,
  acquired boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF requested_worker_id !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'
     OR requested_lease_seconds NOT BETWEEN 30 AND 3600 THEN
    RAISE EXCEPTION 'invalid spatial enrichment lease request';
  END IF;

  RETURN QUERY
  WITH claimed AS (
    INSERT INTO spatial_enrichment_runs (
      ingestion_job_id, data_source_id, status, worker_id, lease_expires_at
    )
    VALUES (
      requested_ingestion_job_id,
      requested_data_source_id,
      'running',
      requested_worker_id,
      clock_timestamp() + make_interval(secs => requested_lease_seconds)
    )
    ON CONFLICT (ingestion_job_id) DO UPDATE
      SET status = 'running',
          worker_id = EXCLUDED.worker_id,
          lease_expires_at = EXCLUDED.lease_expires_at,
          completed_at = NULL,
          error_summary = NULL
      WHERE spatial_enrichment_runs.status <> 'succeeded'
        AND (
          spatial_enrichment_runs.status <> 'running'
          OR spatial_enrichment_runs.lease_expires_at < clock_timestamp()
        )
    RETURNING spatial_enrichment_runs.spatial_enrichment_run_id,
              spatial_enrichment_runs.status,
              true AS acquired
  )
  SELECT claimed.spatial_enrichment_run_id, claimed.status, claimed.acquired FROM claimed
  UNION ALL
  SELECT run.spatial_enrichment_run_id, run.status, false
  FROM spatial_enrichment_runs run
  WHERE run.ingestion_job_id = requested_ingestion_job_id
    AND NOT EXISTS (SELECT 1 FROM claimed)
  LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION renew_spatial_enrichment_lease(
  requested_run_id uuid,
  requested_worker_id text,
  requested_lease_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  affected integer;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF requested_lease_seconds NOT BETWEEN 30 AND 3600 THEN
    RAISE EXCEPTION 'invalid spatial enrichment lease duration';
  END IF;
  UPDATE spatial_enrichment_runs
  SET lease_expires_at = clock_timestamp() + make_interval(secs => requested_lease_seconds)
  WHERE spatial_enrichment_run_id = requested_run_id
    AND worker_id = requested_worker_id
    AND status = 'running';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$$;

CREATE OR REPLACE FUNCTION list_properties_for_spatial_enrichment(
  requested_ingestion_job_id uuid,
  requested_after_property_id uuid,
  requested_limit integer
)
RETURNS TABLE (property_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  RETURN QUERY
  SELECT DISTINCT link.property_id
  FROM canonical_property_source_links link
  JOIN raw_source_records raw
    ON raw.raw_record_id = link.raw_record_id
   AND raw.ingested_at = link.raw_record_ingested_at
  JOIN properties property ON property.property_id = link.property_id
  WHERE raw.ingestion_job_id = requested_ingestion_job_id
    AND link.property_id IS NOT NULL
    AND property.record_status = 'active'
    AND (requested_after_property_id IS NULL OR link.property_id > requested_after_property_id)
  ORDER BY link.property_id
  LIMIT LEAST(GREATEST(requested_limit, 1), 1000);
END;
$$;

CREATE OR REPLACE FUNCTION finish_spatial_enrichment_run(
  requested_run_id uuid,
  requested_worker_id text,
  requested_status text,
  requested_counters jsonb,
  requested_error_type text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  affected integer;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF requested_status NOT IN ('succeeded', 'partial', 'failed')
     OR jsonb_typeof(requested_counters) <> 'object'
     OR (
       requested_error_type IS NOT NULL
       AND requested_error_type !~ '^[A-Za-z][A-Za-z0-9_.:-]{0,99}$'
     ) THEN
    RAISE EXCEPTION 'invalid spatial enrichment completion';
  END IF;

  UPDATE spatial_enrichment_runs
  SET status = requested_status,
      properties_read = COALESCE((requested_counters->>'propertiesRead')::bigint, 0),
      coordinates_updated = COALESCE((requested_counters->>'coordinatesUpdated')::bigint, 0),
      neighborhoods_assigned = COALESCE((requested_counters->>'neighborhoodsAssigned')::bigint, 0),
      schools_assigned = COALESCE((requested_counters->>'schoolsAssigned')::bigint, 0),
      crime_statistics_updated =
        COALESCE((requested_counters->>'crimeStatisticsUpdated')::bigint, 0),
      flood_risks_updated = COALESCE((requested_counters->>'floodRisksUpdated')::bigint, 0),
      hazard_exposures_updated =
        COALESCE((requested_counters->>'hazardExposuresUpdated')::bigint, 0),
      environmental_risks_updated =
        COALESCE((requested_counters->>'environmentalRisksUpdated')::bigint, 0),
      completed_at = clock_timestamp(),
      error_summary = CASE
        WHEN requested_error_type IS NULL THEN NULL
        ELSE jsonb_build_object('type', requested_error_type)
      END
  WHERE spatial_enrichment_run_id = requested_run_id
    AND worker_id = requested_worker_id
    AND status = 'running';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$$;

REVOKE ALL ON TABLE property_coordinate_observations, spatial_enrichment_runs FROM PUBLIC;
REVOKE ALL ON FUNCTION
  start_spatial_enrichment_run(uuid, uuid, text, integer),
  renew_spatial_enrichment_lease(uuid, text, integer),
  list_properties_for_spatial_enrichment(uuid, uuid, integer),
  finish_spatial_enrichment_run(uuid, text, text, jsonb, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  start_spatial_enrichment_run(uuid, uuid, text, integer),
  renew_spatial_enrichment_lease(uuid, text, integer),
  list_properties_for_spatial_enrichment(uuid, uuid, integer),
  finish_spatial_enrichment_run(uuid, text, text, jsonb, text)
TO eagleeye_ingestion;

COMMIT;
