BEGIN;

ALTER TABLE property_crime_statistics
  ADD COLUMN county_id uuid REFERENCES counties(county_id);

UPDATE property_crime_statistics statistic
SET county_id = property.county_id
FROM properties property
WHERE property.property_id = statistic.property_id;

ALTER TABLE property_crime_statistics
  ALTER COLUMN county_id SET NOT NULL;

CREATE INDEX idx_property_crime_statistics_county_cohort
  ON property_crime_statistics (
    county_id, period_start, period_end, radius_miles, crime_index, property_id
  );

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

REVOKE ALL ON FUNCTION calculate_property_crime_statistics_batch(jsonb, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION calculate_property_crime_statistics_batch(jsonb, date)
  TO eagleeye_ingestion;

COMMIT;
