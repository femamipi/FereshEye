BEGIN;

DROP POLICY IF EXISTS property_environmental_risks_source_select
  ON property_environmental_risks;
DROP POLICY IF EXISTS environmental_sites_source_select ON environmental_sites;
DROP POLICY IF EXISTS property_hazard_exposures_source_select ON property_hazard_exposures;
DROP POLICY IF EXISTS hazard_zones_source_select ON hazard_zones;
DROP POLICY IF EXISTS property_flood_risk_source_select ON property_flood_risk;
DROP POLICY IF EXISTS flood_zones_source_select ON flood_zones;
DROP POLICY IF EXISTS property_crime_statistics_source_select ON property_crime_statistics;
DROP POLICY IF EXISTS property_school_assignments_source_select ON property_school_assignments;
DROP POLICY IF EXISTS school_ratings_source_select ON school_ratings;
DROP POLICY IF EXISTS school_zones_source_select ON school_attendance_zones;
DROP POLICY IF EXISTS schools_source_select ON schools;
DROP POLICY IF EXISTS neighborhood_statistics_source_select ON neighborhood_statistics;
DROP POLICY IF EXISTS property_neighborhoods_source_select ON property_neighborhoods;
DROP POLICY IF EXISTS neighborhoods_source_select ON neighborhoods;

ALTER TABLE neighborhoods NO FORCE ROW LEVEL SECURITY;
ALTER TABLE property_neighborhoods NO FORCE ROW LEVEL SECURITY;
ALTER TABLE neighborhood_statistics NO FORCE ROW LEVEL SECURITY;
ALTER TABLE schools NO FORCE ROW LEVEL SECURITY;
ALTER TABLE school_attendance_zones NO FORCE ROW LEVEL SECURITY;
ALTER TABLE school_ratings NO FORCE ROW LEVEL SECURITY;
ALTER TABLE property_school_assignments NO FORCE ROW LEVEL SECURITY;
ALTER TABLE property_crime_statistics NO FORCE ROW LEVEL SECURITY;
ALTER TABLE flood_zones NO FORCE ROW LEVEL SECURITY;
ALTER TABLE property_flood_risk NO FORCE ROW LEVEL SECURITY;
ALTER TABLE hazard_zones NO FORCE ROW LEVEL SECURITY;
ALTER TABLE property_hazard_exposures NO FORCE ROW LEVEL SECURITY;
ALTER TABLE environmental_sites NO FORCE ROW LEVEL SECURITY;
ALTER TABLE property_environmental_risks NO FORCE ROW LEVEL SECURITY;

ALTER TABLE neighborhoods DISABLE ROW LEVEL SECURITY;
ALTER TABLE property_neighborhoods DISABLE ROW LEVEL SECURITY;
ALTER TABLE neighborhood_statistics DISABLE ROW LEVEL SECURITY;
ALTER TABLE schools DISABLE ROW LEVEL SECURITY;
ALTER TABLE school_attendance_zones DISABLE ROW LEVEL SECURITY;
ALTER TABLE school_ratings DISABLE ROW LEVEL SECURITY;
ALTER TABLE property_school_assignments DISABLE ROW LEVEL SECURITY;
ALTER TABLE property_crime_statistics DISABLE ROW LEVEL SECURITY;
ALTER TABLE flood_zones DISABLE ROW LEVEL SECURITY;
ALTER TABLE property_flood_risk DISABLE ROW LEVEL SECURITY;
ALTER TABLE hazard_zones DISABLE ROW LEVEL SECURITY;
ALTER TABLE property_hazard_exposures DISABLE ROW LEVEL SECURITY;
ALTER TABLE environmental_sites DISABLE ROW LEVEL SECURITY;
ALTER TABLE property_environmental_risks DISABLE ROW LEVEL SECURITY;

DROP FUNCTION finish_spatial_enrichment_run_v2(uuid, text, bigint, text, jsonb, text);
DROP FUNCTION enrich_property_environmental_risks_batch_fenced(uuid, text, bigint, jsonb, date);
DROP FUNCTION calculate_property_crime_statistics_batch_fenced(uuid, text, bigint, jsonb, date);
DROP FUNCTION assign_property_schools_batch_fenced(uuid, text, bigint, jsonb, date);
DROP FUNCTION assign_property_neighborhoods_batch_fenced(uuid, text, bigint, jsonb);
DROP FUNCTION enrich_property_coordinates_batch_fenced(uuid, text, bigint, jsonb);
DROP FUNCTION assign_property_schools_batch_v2(jsonb, date);
DROP FUNCTION list_properties_for_spatial_enrichment_v2(uuid, text, bigint, uuid, uuid, integer);
DROP FUNCTION assert_spatial_enrichment_fence(uuid, text, bigint);
DROP FUNCTION renew_spatial_enrichment_lease_v2(uuid, text, bigint, integer);
DROP FUNCTION start_spatial_enrichment_run_v2(uuid, uuid, text, integer);

DROP TRIGGER trg_environmental_spatial_invalidation ON environmental_sites;
DROP TRIGGER trg_hazard_spatial_invalidation ON hazard_zones;
DROP TRIGGER trg_flood_spatial_invalidation ON flood_zones;
DROP TRIGGER trg_crime_spatial_invalidation ON crime_incidents;
DROP TRIGGER trg_school_zone_spatial_invalidation ON school_attendance_zones;
DROP TRIGGER trg_school_spatial_invalidation ON schools;
DROP TRIGGER trg_neighborhood_spatial_invalidation ON neighborhoods;
DROP FUNCTION queue_spatial_reference_change();

DROP INDEX idx_properties_active_map_cursor;
DROP TABLE spatial_reference_invalidations;
ALTER TABLE spatial_enrichment_runs DROP COLUMN lease_generation;
ALTER TABLE property_crime_statistics
  DROP CONSTRAINT chk_property_crime_source_ids_no_null,
  DROP COLUMN source_data_source_ids;
ALTER TABLE neighborhoods DROP COLUMN data_source_id;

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
           LEAST(
             100,
             COALESCE(sum(
               CASE lower(COALESCE(incident.severity, ''))
                 WHEN 'critical' THEN 5
                 WHEN 'high' THEN 4
                 WHEN 'medium' THEN 2
                 ELSE 1
               END
             ), 0)
           )::numeric(10,4) AS crime_index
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
      violent_incidents, property_incidents, crime_index, calculated_at
    )
    SELECT aggregates.property_id, aggregates.county_id,
           requested_period_end - 364, requested_period_end,
           1.000, aggregates.total_incidents, aggregates.violent_incidents,
           aggregates.property_incidents, aggregates.crime_index, clock_timestamp()
    FROM aggregates
    ON CONFLICT (property_id, period_start, period_end, radius_miles) DO UPDATE
      SET county_id = EXCLUDED.county_id,
          total_incidents = EXCLUDED.total_incidents,
          violent_incidents = EXCLUDED.violent_incidents,
          property_incidents = EXCLUDED.property_incidents,
          crime_index = EXCLUDED.crime_index,
          calculated_at = EXCLUDED.calculated_at
    RETURNING property_id
  )
  SELECT count(*)::integer INTO updated_count FROM persisted;

  WITH requested AS (
    SELECT DISTINCT value::uuid AS property_id
    FROM jsonb_array_elements_text(requested_property_ids)
  ),
  requested_counties AS (
    SELECT DISTINCT property.county_id
    FROM requested
    JOIN properties property ON property.property_id = requested.property_id
  ),
  cohort AS (
    SELECT statistic.property_crime_stat_id, statistic.property_id,
           percent_rank() OVER (
             PARTITION BY statistic.county_id
             ORDER BY statistic.crime_index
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
  JOIN requested ON requested.property_id = cohort.property_id
  WHERE statistic.property_crime_stat_id = cohort.property_crime_stat_id;

  RETURN updated_count;
END;
$$;

GRANT EXECUTE ON FUNCTION
  start_spatial_enrichment_run(uuid, uuid, text, integer),
  renew_spatial_enrichment_lease(uuid, text, integer),
  list_properties_for_spatial_enrichment(uuid, uuid, integer),
  finish_spatial_enrichment_run(uuid, text, text, jsonb, text),
  enrich_property_coordinates_batch(jsonb),
  assign_property_neighborhoods_batch(jsonb),
  assign_property_schools_batch(jsonb),
  calculate_property_crime_statistics_batch(jsonb, date),
  enrich_property_environmental_risks_batch(jsonb, date)
TO eagleeye_ingestion;

COMMIT;
