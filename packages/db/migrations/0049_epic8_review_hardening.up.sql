BEGIN;

ALTER TABLE neighborhoods
  ADD COLUMN data_source_id uuid REFERENCES data_sources(data_source_id);

ALTER TABLE property_crime_statistics
  ADD COLUMN source_data_source_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  ADD CONSTRAINT chk_property_crime_source_ids_no_null
    CHECK (array_position(source_data_source_ids, NULL) IS NULL);

ALTER TABLE spatial_enrichment_runs
  ADD COLUMN lease_generation bigint NOT NULL DEFAULT 0 CHECK (lease_generation >= 0);

CREATE TABLE spatial_reference_invalidations (
  spatial_reference_invalidation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (
    reason IN (
      'neighborhood', 'school', 'crime', 'flood', 'hazard', 'environmental'
    )
  ),
  state_id uuid REFERENCES states(state_id),
  county_id uuid REFERENCES counties(county_id),
  as_of_date date NOT NULL,
  claimed_run_id uuid REFERENCES spatial_enrichment_runs(spatial_enrichment_run_id)
    ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz,
  CHECK (state_id IS NOT NULL OR county_id IS NOT NULL),
  CHECK (resolved_at IS NULL OR claimed_run_id IS NOT NULL)
);

CREATE UNIQUE INDEX uq_spatial_reference_invalidations_pending
  ON spatial_reference_invalidations(data_source_id, reason, state_id, county_id)
  NULLS NOT DISTINCT
  WHERE resolved_at IS NULL;

CREATE INDEX idx_spatial_reference_invalidations_claim
  ON spatial_reference_invalidations(claimed_run_id, spatial_reference_invalidation_id)
  WHERE resolved_at IS NULL;

CREATE INDEX idx_properties_active_map_cursor
  ON properties(property_id)
  WHERE record_status = 'active' AND geom IS NOT NULL;

CREATE OR REPLACE FUNCTION queue_spatial_reference_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  payload jsonb;
  requested_source_id uuid;
  requested_state_id uuid;
  requested_county_id uuid;
  requested_reason text;
  requested_as_of_date date;
BEGIN
  payload := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  requested_source_id := NULLIF(payload->>'data_source_id', '')::uuid;
  requested_state_id := NULLIF(payload->>'state_id', '')::uuid;
  requested_county_id := NULLIF(payload->>'county_id', '')::uuid;

  IF TG_TABLE_NAME = 'neighborhoods' THEN
    requested_reason := 'neighborhood';
  ELSIF TG_TABLE_NAME IN ('schools', 'school_attendance_zones') THEN
    requested_reason := 'school';
    IF TG_TABLE_NAME = 'school_attendance_zones' THEN
      SELECT school.data_source_id, school.state_id, school.county_id
      INTO requested_source_id, requested_state_id, requested_county_id
      FROM schools school
      WHERE school.school_id = NULLIF(payload->>'school_id', '')::uuid;
      requested_source_id :=
        COALESCE(NULLIF(payload->>'data_source_id', '')::uuid, requested_source_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'crime_incidents' THEN
    requested_reason := 'crime';
  ELSIF TG_TABLE_NAME = 'flood_zones' THEN
    requested_reason := 'flood';
  ELSIF TG_TABLE_NAME = 'hazard_zones' THEN
    requested_reason := 'hazard';
  ELSIF TG_TABLE_NAME = 'environmental_sites' THEN
    requested_reason := 'environmental';
  ELSE
    RETURN NULL;
  END IF;

  requested_as_of_date := COALESCE(
    NULLIF(payload->>'effective_date', '')::date,
    NULLIF(payload->>'incident_date', '')::date,
    current_date
  );

  IF requested_source_id IS NOT NULL
     AND (requested_state_id IS NOT NULL OR requested_county_id IS NOT NULL) THEN
    INSERT INTO spatial_reference_invalidations (
      data_source_id, reason, state_id, county_id, as_of_date
    )
    VALUES (
      requested_source_id,
      requested_reason,
      requested_state_id,
      requested_county_id,
      requested_as_of_date
    )
    ON CONFLICT (
      data_source_id, reason, state_id, county_id
    ) WHERE resolved_at IS NULL
    DO UPDATE SET
      as_of_date = GREATEST(
        spatial_reference_invalidations.as_of_date,
        EXCLUDED.as_of_date
      ),
      created_at = LEAST(
        spatial_reference_invalidations.created_at,
        EXCLUDED.created_at
      );
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_neighborhood_spatial_invalidation
AFTER INSERT OR UPDATE OR DELETE ON neighborhoods
FOR EACH ROW EXECUTE FUNCTION queue_spatial_reference_change();
CREATE TRIGGER trg_school_spatial_invalidation
AFTER INSERT OR UPDATE OR DELETE ON schools
FOR EACH ROW EXECUTE FUNCTION queue_spatial_reference_change();
CREATE TRIGGER trg_school_zone_spatial_invalidation
AFTER INSERT OR UPDATE OR DELETE ON school_attendance_zones
FOR EACH ROW EXECUTE FUNCTION queue_spatial_reference_change();
CREATE TRIGGER trg_crime_spatial_invalidation
AFTER INSERT OR UPDATE OR DELETE ON crime_incidents
FOR EACH ROW EXECUTE FUNCTION queue_spatial_reference_change();
CREATE TRIGGER trg_flood_spatial_invalidation
AFTER INSERT OR UPDATE OR DELETE ON flood_zones
FOR EACH ROW EXECUTE FUNCTION queue_spatial_reference_change();
CREATE TRIGGER trg_hazard_spatial_invalidation
AFTER INSERT OR UPDATE OR DELETE ON hazard_zones
FOR EACH ROW EXECUTE FUNCTION queue_spatial_reference_change();
CREATE TRIGGER trg_environmental_spatial_invalidation
AFTER INSERT OR UPDATE OR DELETE ON environmental_sites
FOR EACH ROW EXECUTE FUNCTION queue_spatial_reference_change();

CREATE OR REPLACE FUNCTION start_spatial_enrichment_run_v2(
  requested_ingestion_job_id uuid,
  requested_data_source_id uuid,
  requested_worker_id text,
  requested_lease_seconds integer
)
RETURNS TABLE (
  spatial_enrichment_run_id uuid,
  status text,
  acquired boolean,
  lease_generation bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  legacy_state record;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;

  SELECT * INTO legacy_state
  FROM start_spatial_enrichment_run(
    requested_ingestion_job_id,
    requested_data_source_id,
    requested_worker_id,
    requested_lease_seconds
  );

  IF legacy_state.acquired THEN
    UPDATE spatial_enrichment_runs run
    SET lease_generation = run.lease_generation + 1
    WHERE run.spatial_enrichment_run_id = legacy_state.spatial_enrichment_run_id
      AND run.worker_id = requested_worker_id
      AND run.status = 'running'
    RETURNING run.lease_generation INTO lease_generation;

    UPDATE spatial_reference_invalidations invalidation
    SET claimed_run_id = legacy_state.spatial_enrichment_run_id
    WHERE invalidation.data_source_id = requested_data_source_id
      AND invalidation.resolved_at IS NULL
      AND (
        invalidation.claimed_run_id IS NULL
        OR invalidation.claimed_run_id = legacy_state.spatial_enrichment_run_id
      );
  ELSE
    SELECT run.lease_generation INTO lease_generation
    FROM spatial_enrichment_runs run
    WHERE run.spatial_enrichment_run_id = legacy_state.spatial_enrichment_run_id;
  END IF;

  spatial_enrichment_run_id := legacy_state.spatial_enrichment_run_id;
  status := legacy_state.status;
  acquired := legacy_state.acquired;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION renew_spatial_enrichment_lease_v2(
  requested_run_id uuid,
  requested_worker_id text,
  requested_generation bigint,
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
  IF requested_lease_seconds NOT BETWEEN 30 AND 3600 OR requested_generation < 1 THEN
    RAISE EXCEPTION 'invalid spatial enrichment lease request';
  END IF;

  UPDATE spatial_enrichment_runs run
  SET lease_expires_at = clock_timestamp() + make_interval(secs => requested_lease_seconds)
  WHERE run.spatial_enrichment_run_id = requested_run_id
    AND run.worker_id = requested_worker_id
    AND run.lease_generation = requested_generation
    AND run.status = 'running'
    AND run.lease_expires_at >= clock_timestamp();
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$$;

CREATE OR REPLACE FUNCTION assert_spatial_enrichment_fence(
  requested_run_id uuid,
  requested_worker_id text,
  requested_generation bigint
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(requested_run_id::text, 0));
  IF NOT EXISTS (
    SELECT 1
    FROM spatial_enrichment_runs run
    WHERE run.spatial_enrichment_run_id = requested_run_id
      AND run.worker_id = requested_worker_id
      AND run.lease_generation = requested_generation
      AND run.status = 'running'
      AND run.lease_expires_at >= clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'spatial enrichment lease fence was lost'
      USING ERRCODE = '55000';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION list_properties_for_spatial_enrichment_v2(
  requested_run_id uuid,
  requested_worker_id text,
  requested_generation bigint,
  requested_ingestion_job_id uuid,
  requested_after_property_id uuid,
  requested_limit integer
)
RETURNS TABLE (property_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  PERFORM assert_spatial_enrichment_fence(
    requested_run_id, requested_worker_id, requested_generation
  );

  RETURN QUERY
  WITH directly_changed AS (
    SELECT DISTINCT link.property_id
    FROM canonical_property_source_links link
    JOIN raw_source_records raw
      ON raw.raw_record_id = link.raw_record_id
     AND raw.ingested_at = link.raw_record_ingested_at
    WHERE raw.ingestion_job_id = requested_ingestion_job_id
      AND link.property_id IS NOT NULL
  ),
  invalidated AS (
    SELECT DISTINCT property.property_id
    FROM spatial_reference_invalidations invalidation
    JOIN properties property
      ON property.record_status = 'active'
     AND (
       (invalidation.county_id IS NOT NULL AND property.county_id = invalidation.county_id)
       OR (
         invalidation.county_id IS NULL
         AND invalidation.state_id IS NOT NULL
         AND property.state_id = invalidation.state_id
       )
     )
    WHERE invalidation.claimed_run_id = requested_run_id
      AND invalidation.resolved_at IS NULL
  ),
  requested AS (
    SELECT directly_changed.property_id FROM directly_changed
    UNION
    SELECT invalidated.property_id FROM invalidated
  )
  SELECT requested.property_id
  FROM requested
  JOIN properties property ON property.property_id = requested.property_id
  WHERE property.record_status = 'active'
    AND (
      requested_after_property_id IS NULL
      OR requested.property_id > requested_after_property_id
    )
  ORDER BY requested.property_id
  LIMIT LEAST(GREATEST(requested_limit, 1), 1000);
END;
$$;

CREATE OR REPLACE FUNCTION assign_property_schools_batch_v2(
  requested_property_ids jsonb,
  requested_as_of_date date
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  assigned_count integer;
  requested_school_year text;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF jsonb_typeof(requested_property_ids) <> 'array'
     OR jsonb_array_length(requested_property_ids) > 1000
     OR requested_as_of_date IS NULL THEN
    RAISE EXCEPTION 'school assignment request is invalid';
  END IF;

  requested_school_year := concat(
    extract(year FROM requested_as_of_date)::integer,
    '-',
    extract(year FROM requested_as_of_date)::integer + 1
  );

  DELETE FROM property_school_assignments assignment
  WHERE assignment.property_id IN (
    SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(requested_property_ids)
  );

  WITH requested AS (
    SELECT DISTINCT value::uuid AS property_id
    FROM jsonb_array_elements_text(requested_property_ids)
  ),
  properties_in_scope AS (
    SELECT property.property_id, property.county_id, property.geom, property.geog
    FROM requested
    JOIN properties property
      ON property.property_id = requested.property_id
     AND property.record_status = 'active'
     AND property.geom IS NOT NULL
     AND property.geog IS NOT NULL
  ),
  zone_candidates AS (
    SELECT property.property_id, school.school_id, zone.school_zone_id,
           zone.school_year,
           CASE WHEN school.geom IS NULL THEN NULL
             ELSE (ST_Distance(property.geog, school.geom::geography) / 1609.344)::numeric(8,4)
           END AS distance_miles,
           'attendance_zone'::text AS assignment_method,
           1.0000::numeric(5,4) AS confidence_score,
           1 AS method_priority,
           COALESCE(school.school_type, 'unspecified') AS school_type
    FROM properties_in_scope property
    JOIN school_attendance_zones zone
      ON zone.geometry && property.geom
     AND ST_Covers(zone.geometry, property.geom)
     AND zone.school_year = requested_school_year
    JOIN schools school
      ON school.school_id = zone.school_id
     AND (school.county_id IS NULL OR school.county_id = property.county_id)
  ),
  nearest_candidates AS (
    SELECT property.property_id, school.school_id, NULL::uuid AS school_zone_id,
           requested_school_year AS school_year,
           (ST_Distance(property.geog, school.geom::geography) / 1609.344)::numeric(8,4)
             AS distance_miles,
           'nearest_school'::text AS assignment_method,
           0.6000::numeric(5,4) AS confidence_score,
           2 AS method_priority,
           COALESCE(school.school_type, 'unspecified') AS school_type
    FROM properties_in_scope property
    JOIN schools school
      ON school.county_id = property.county_id
     AND school.geom IS NOT NULL
     AND ST_DWithin(property.geog, school.geom::geography, 32186.88)
  ),
  ranked AS (
    SELECT candidate.*,
           row_number() OVER (
             PARTITION BY candidate.property_id, candidate.school_type
             ORDER BY candidate.method_priority,
                      candidate.distance_miles NULLS LAST,
                      candidate.school_id
           ) AS assignment_rank
    FROM (
      SELECT * FROM zone_candidates
      UNION ALL
      SELECT * FROM nearest_candidates
    ) candidate
  ),
  assigned AS (
    INSERT INTO property_school_assignments (
      property_id, school_id, school_zone_id, school_year, distance_miles,
      assignment_method, confidence_score
    )
    SELECT property_id, school_id, school_zone_id, school_year, distance_miles,
           assignment_method, confidence_score
    FROM ranked
    WHERE assignment_rank = 1
    RETURNING property_school_assignment_id
  )
  SELECT count(*)::integer INTO assigned_count FROM assigned;

  RETURN assigned_count;
END;
$$;

CREATE OR REPLACE FUNCTION calculate_property_crime_statistics_batch(
  requested_property_ids jsonb,
  requested_period_end date
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  updated_count integer;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF jsonb_typeof(requested_property_ids) <> 'array'
     OR jsonb_array_length(requested_property_ids) > 1000
     OR requested_period_end IS NULL THEN
    RAISE EXCEPTION 'crime statistics request is invalid';
  END IF;

  WITH requested AS (
    SELECT DISTINCT value::uuid AS property_id
    FROM jsonb_array_elements_text(requested_property_ids)
  ),
  properties_in_scope AS (
    SELECT property.property_id, property.county_id, property.geog
    FROM requested
    JOIN properties property
      ON property.property_id = requested.property_id
     AND property.record_status = 'active'
     AND property.geog IS NOT NULL
  ),
  aggregates AS (
    SELECT property.property_id, property.county_id,
           count(incident.crime_incident_id)::integer AS total_incidents,
           count(incident.crime_incident_id) FILTER (
             WHERE lower(incident.offense_category) IN (
               'violent', 'assault', 'homicide', 'robbery', 'sexual_offense'
             )
             OR lower(COALESCE(incident.severity, '')) IN ('critical', 'high')
           )::integer AS violent_incidents,
           count(incident.crime_incident_id) FILTER (
             WHERE lower(incident.offense_category) IN (
               'property', 'burglary', 'theft', 'arson', 'vandalism'
             )
           )::integer AS property_incidents,
           LEAST(100, COALESCE(sum(
             CASE
               WHEN incident.crime_incident_id IS NULL THEN 0
               WHEN lower(COALESCE(incident.severity, '')) = 'critical' THEN 5
               WHEN lower(COALESCE(incident.severity, '')) = 'high' THEN 4
               WHEN lower(COALESCE(incident.severity, '')) = 'medium' THEN 2
               ELSE 1
             END
           ), 0))::numeric(10,4) AS crime_index,
           COALESCE(
             array_agg(DISTINCT incident.data_source_id)
               FILTER (WHERE incident.data_source_id IS NOT NULL),
             ARRAY[]::uuid[]
           ) AS source_data_source_ids
    FROM properties_in_scope property
    LEFT JOIN crime_incidents incident
      ON incident.county_id = property.county_id
     AND incident.incident_date BETWEEN requested_period_end - 364 AND requested_period_end
     AND incident.geom IS NOT NULL
     AND ST_DWithin(property.geog, incident.geom::geography, 1609.344)
    GROUP BY property.property_id, property.county_id
  ),
  persisted AS (
    INSERT INTO property_crime_statistics (
      property_id, county_id, period_start, period_end, radius_miles, total_incidents,
      violent_incidents, property_incidents, crime_index, source_data_source_ids,
      calculated_at
    )
    SELECT property_id, county_id, requested_period_end - 364, requested_period_end,
           1.000, total_incidents, violent_incidents, property_incidents, crime_index,
           source_data_source_ids, clock_timestamp()
    FROM aggregates
    ON CONFLICT (property_id, period_start, period_end, radius_miles) DO UPDATE
      SET county_id = EXCLUDED.county_id,
          total_incidents = EXCLUDED.total_incidents,
          violent_incidents = EXCLUDED.violent_incidents,
          property_incidents = EXCLUDED.property_incidents,
          crime_index = EXCLUDED.crime_index,
          source_data_source_ids = EXCLUDED.source_data_source_ids,
          calculated_at = EXCLUDED.calculated_at
    RETURNING property_id
  )
  SELECT count(*)::integer INTO updated_count FROM persisted;

  WITH requested_counties AS (
    SELECT DISTINCT property.county_id
    FROM jsonb_array_elements_text(requested_property_ids) item
    JOIN properties property ON property.property_id = item.value::uuid
  ),
  cohort AS (
    SELECT statistic.property_crime_stat_id,
           percent_rank() OVER (
             PARTITION BY statistic.county_id ORDER BY statistic.crime_index
           ) * 100 AS percentile_county
    FROM property_crime_statistics statistic
    JOIN requested_counties requested_county
      ON requested_county.county_id = statistic.county_id
    WHERE statistic.period_start = requested_period_end - 364
      AND statistic.period_end = requested_period_end
      AND statistic.radius_miles = 1.000
  )
  UPDATE property_crime_statistics statistic
  SET percentile_county = cohort.percentile_county,
      calculated_at = clock_timestamp()
  FROM cohort
  WHERE statistic.property_crime_stat_id = cohort.property_crime_stat_id;

  RETURN updated_count;
END;
$$;

CREATE OR REPLACE FUNCTION enrich_property_coordinates_batch_fenced(
  requested_run_id uuid,
  requested_worker_id text,
  requested_generation bigint,
  requested_property_ids jsonb
)
RETURNS TABLE (
  property_id uuid,
  coordinate_method text,
  canonical_updated boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  PERFORM assert_spatial_enrichment_fence(
    requested_run_id, requested_worker_id, requested_generation
  );
  RETURN QUERY SELECT * FROM enrich_property_coordinates_batch(requested_property_ids);
END;
$$;

CREATE OR REPLACE FUNCTION assign_property_neighborhoods_batch_fenced(
  requested_run_id uuid,
  requested_worker_id text,
  requested_generation bigint,
  requested_property_ids jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  PERFORM assert_spatial_enrichment_fence(
    requested_run_id, requested_worker_id, requested_generation
  );
  RETURN assign_property_neighborhoods_batch(requested_property_ids);
END;
$$;

CREATE OR REPLACE FUNCTION assign_property_schools_batch_fenced(
  requested_run_id uuid,
  requested_worker_id text,
  requested_generation bigint,
  requested_property_ids jsonb,
  requested_as_of_date date
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  PERFORM assert_spatial_enrichment_fence(
    requested_run_id, requested_worker_id, requested_generation
  );
  RETURN assign_property_schools_batch_v2(requested_property_ids, requested_as_of_date);
END;
$$;

CREATE OR REPLACE FUNCTION calculate_property_crime_statistics_batch_fenced(
  requested_run_id uuid,
  requested_worker_id text,
  requested_generation bigint,
  requested_property_ids jsonb,
  requested_period_end date
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  PERFORM assert_spatial_enrichment_fence(
    requested_run_id, requested_worker_id, requested_generation
  );
  RETURN calculate_property_crime_statistics_batch(
    requested_property_ids, requested_period_end
  );
END;
$$;

CREATE OR REPLACE FUNCTION enrich_property_environmental_risks_batch_fenced(
  requested_run_id uuid,
  requested_worker_id text,
  requested_generation bigint,
  requested_property_ids jsonb,
  requested_as_of_date date
)
RETURNS TABLE (
  flood_risks_updated integer,
  hazard_exposures_updated integer,
  environmental_risks_updated integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  PERFORM assert_spatial_enrichment_fence(
    requested_run_id, requested_worker_id, requested_generation
  );
  RETURN QUERY SELECT * FROM enrich_property_environmental_risks_batch(
    requested_property_ids, requested_as_of_date
  );
END;
$$;

CREATE OR REPLACE FUNCTION finish_spatial_enrichment_run_v2(
  requested_run_id uuid,
  requested_worker_id text,
  requested_generation bigint,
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
  IF requested_generation < 1
     OR requested_status NOT IN ('succeeded', 'partial', 'failed')
     OR jsonb_typeof(requested_counters) <> 'object'
     OR (
       requested_error_type IS NOT NULL
       AND requested_error_type !~ '^[A-Za-z][A-Za-z0-9_.:-]{0,99}$'
     ) THEN
    RAISE EXCEPTION 'invalid spatial enrichment completion';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(requested_run_id::text, 0));
  UPDATE spatial_enrichment_runs run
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
      error_summary = CASE WHEN requested_error_type IS NULL THEN NULL
        ELSE jsonb_build_object('type', requested_error_type) END
  WHERE run.spatial_enrichment_run_id = requested_run_id
    AND run.worker_id = requested_worker_id
    AND run.lease_generation = requested_generation
    AND run.status = 'running'
    AND (
      requested_status = 'failed'
      OR run.lease_expires_at >= clock_timestamp()
    );
  GET DIAGNOSTICS affected = ROW_COUNT;

  IF affected = 1 AND requested_status = 'succeeded' THEN
    UPDATE spatial_reference_invalidations
    SET resolved_at = clock_timestamp()
    WHERE claimed_run_id = requested_run_id
      AND resolved_at IS NULL;
  END IF;
  RETURN affected = 1;
END;
$$;

ALTER TABLE neighborhoods ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_neighborhoods ENABLE ROW LEVEL SECURITY;
ALTER TABLE neighborhood_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_attendance_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_school_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_crime_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE flood_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_flood_risk ENABLE ROW LEVEL SECURITY;
ALTER TABLE hazard_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_hazard_exposures ENABLE ROW LEVEL SECURITY;
ALTER TABLE environmental_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_environmental_risks ENABLE ROW LEVEL SECURITY;

ALTER TABLE neighborhoods FORCE ROW LEVEL SECURITY;
ALTER TABLE property_neighborhoods FORCE ROW LEVEL SECURITY;
ALTER TABLE neighborhood_statistics FORCE ROW LEVEL SECURITY;
ALTER TABLE schools FORCE ROW LEVEL SECURITY;
ALTER TABLE school_attendance_zones FORCE ROW LEVEL SECURITY;
ALTER TABLE school_ratings FORCE ROW LEVEL SECURITY;
ALTER TABLE property_school_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE property_crime_statistics FORCE ROW LEVEL SECURITY;
ALTER TABLE flood_zones FORCE ROW LEVEL SECURITY;
ALTER TABLE property_flood_risk FORCE ROW LEVEL SECURITY;
ALTER TABLE hazard_zones FORCE ROW LEVEL SECURITY;
ALTER TABLE property_hazard_exposures FORCE ROW LEVEL SECURITY;
ALTER TABLE environmental_sites FORCE ROW LEVEL SECURITY;
ALTER TABLE property_environmental_risks FORCE ROW LEVEL SECURITY;

CREATE POLICY neighborhoods_source_select ON neighborhoods
  FOR SELECT USING (app_can_access_data_source(data_source_id));
CREATE POLICY property_neighborhoods_source_select ON property_neighborhoods
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM neighborhoods neighborhood
      WHERE neighborhood.neighborhood_id = property_neighborhoods.neighborhood_id
    )
  );
CREATE POLICY neighborhood_statistics_source_select ON neighborhood_statistics
  FOR SELECT USING (app_can_access_data_source(data_source_id));
CREATE POLICY schools_source_select ON schools
  FOR SELECT USING (app_can_access_data_source(data_source_id));
CREATE POLICY school_zones_source_select ON school_attendance_zones
  FOR SELECT USING (app_can_access_data_source(data_source_id));
CREATE POLICY school_ratings_source_select ON school_ratings
  FOR SELECT USING (app_can_access_data_source(data_source_id));
CREATE POLICY property_school_assignments_source_select ON property_school_assignments
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM schools school
      WHERE school.school_id = property_school_assignments.school_id
    )
    AND (
      property_school_assignments.school_zone_id IS NULL
      OR EXISTS (
        SELECT 1 FROM school_attendance_zones zone
        WHERE zone.school_zone_id = property_school_assignments.school_zone_id
      )
    )
  );
CREATE POLICY property_crime_statistics_source_select ON property_crime_statistics
  FOR SELECT USING (
    NOT EXISTS (
      SELECT 1
      FROM unnest(source_data_source_ids) source(data_source_id)
      WHERE NOT app_can_access_data_source(source.data_source_id)
    )
  );
CREATE POLICY flood_zones_source_select ON flood_zones
  FOR SELECT USING (app_can_access_data_source(data_source_id));
CREATE POLICY property_flood_risk_source_select ON property_flood_risk
  FOR SELECT USING (
    flood_zone_id IS NULL
    OR EXISTS (
      SELECT 1 FROM flood_zones zone
      WHERE zone.flood_zone_id = property_flood_risk.flood_zone_id
    )
  );
CREATE POLICY hazard_zones_source_select ON hazard_zones
  FOR SELECT USING (app_can_access_data_source(data_source_id));
CREATE POLICY property_hazard_exposures_source_select ON property_hazard_exposures
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM hazard_zones zone
      WHERE zone.hazard_zone_id = property_hazard_exposures.hazard_zone_id
    )
  );
CREATE POLICY environmental_sites_source_select ON environmental_sites
  FOR SELECT USING (app_can_access_data_source(data_source_id));
CREATE POLICY property_environmental_risks_source_select ON property_environmental_risks
  FOR SELECT USING (
    environmental_site_id IS NULL
    OR EXISTS (
      SELECT 1 FROM environmental_sites site
      WHERE site.environmental_site_id =
        property_environmental_risks.environmental_site_id
    )
  );

REVOKE EXECUTE ON FUNCTION
  start_spatial_enrichment_run(uuid, uuid, text, integer),
  renew_spatial_enrichment_lease(uuid, text, integer),
  list_properties_for_spatial_enrichment(uuid, uuid, integer),
  finish_spatial_enrichment_run(uuid, text, text, jsonb, text),
  enrich_property_coordinates_batch(jsonb),
  assign_property_neighborhoods_batch(jsonb),
  assign_property_schools_batch(jsonb),
  calculate_property_crime_statistics_batch(jsonb, date),
  enrich_property_environmental_risks_batch(jsonb, date)
FROM eagleeye_ingestion;

REVOKE ALL ON TABLE spatial_reference_invalidations FROM PUBLIC;
REVOKE ALL ON FUNCTION
  queue_spatial_reference_change(),
  start_spatial_enrichment_run_v2(uuid, uuid, text, integer),
  renew_spatial_enrichment_lease_v2(uuid, text, bigint, integer),
  assert_spatial_enrichment_fence(uuid, text, bigint),
  list_properties_for_spatial_enrichment_v2(uuid, text, bigint, uuid, uuid, integer),
  assign_property_schools_batch_v2(jsonb, date),
  enrich_property_coordinates_batch_fenced(uuid, text, bigint, jsonb),
  assign_property_neighborhoods_batch_fenced(uuid, text, bigint, jsonb),
  assign_property_schools_batch_fenced(uuid, text, bigint, jsonb, date),
  calculate_property_crime_statistics_batch_fenced(uuid, text, bigint, jsonb, date),
  enrich_property_environmental_risks_batch_fenced(uuid, text, bigint, jsonb, date),
  finish_spatial_enrichment_run_v2(uuid, text, bigint, text, jsonb, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  start_spatial_enrichment_run_v2(uuid, uuid, text, integer),
  renew_spatial_enrichment_lease_v2(uuid, text, bigint, integer),
  list_properties_for_spatial_enrichment_v2(uuid, text, bigint, uuid, uuid, integer),
  enrich_property_coordinates_batch_fenced(uuid, text, bigint, jsonb),
  assign_property_neighborhoods_batch_fenced(uuid, text, bigint, jsonb),
  assign_property_schools_batch_fenced(uuid, text, bigint, jsonb, date),
  calculate_property_crime_statistics_batch_fenced(uuid, text, bigint, jsonb, date),
  enrich_property_environmental_risks_batch_fenced(uuid, text, bigint, jsonb, date),
  finish_spatial_enrichment_run_v2(uuid, text, bigint, text, jsonb, text)
TO eagleeye_ingestion;

COMMIT;
