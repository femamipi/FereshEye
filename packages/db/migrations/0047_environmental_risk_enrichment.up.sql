BEGIN;

CREATE UNIQUE INDEX uq_property_environmental_risk_site_type
  ON property_environmental_risks(property_id, environmental_site_id, risk_type)
  WHERE environmental_site_id IS NOT NULL;

CREATE OR REPLACE FUNCTION enrich_property_environmental_risks_batch(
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
DECLARE
  flood_count integer;
  hazard_count integer;
  environmental_count integer;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF jsonb_typeof(requested_property_ids) <> 'array'
     OR jsonb_array_length(requested_property_ids) > 1000
     OR requested_as_of_date IS NULL THEN
    RAISE EXCEPTION 'environmental risk enrichment request is invalid';
  END IF;

  DELETE FROM property_flood_risk risk
  WHERE risk.property_id IN (
    SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(requested_property_ids)
  );

  WITH requested AS (
    SELECT DISTINCT value::uuid AS property_id
    FROM jsonb_array_elements_text(requested_property_ids)
  ),
  candidates AS (
    SELECT property.property_id, zone.flood_zone_id, zone.zone_code,
           COALESCE(zone.effective_date, requested_as_of_date) AS effective_date,
           row_number() OVER (
             PARTITION BY property.property_id
             ORDER BY zone.effective_date DESC NULLS LAST,
                      ST_Area(zone.geometry::geography), zone.flood_zone_id
           ) AS match_rank,
           (
             upper(zone.zone_code) ~ '^[AV]'
             OR lower(COALESCE(zone.flood_risk_category, '')) IN ('high', 'very_high', 'severe')
           ) AS in_special_flood_hazard_area,
           CASE lower(COALESCE(zone.flood_risk_category, ''))
             WHEN 'severe' THEN 1.0000
             WHEN 'very_high' THEN 0.9500
             WHEN 'high' THEN 0.8500
             WHEN 'moderate' THEN 0.6000
             WHEN 'low' THEN 0.2500
             ELSE 0.5000
           END::numeric(5,4) AS risk_score
    FROM requested
    JOIN properties property
      ON property.property_id = requested.property_id
     AND property.record_status = 'active'
     AND property.geom IS NOT NULL
    JOIN flood_zones zone
      ON (zone.county_id IS NULL OR zone.county_id = property.county_id)
     AND zone.geometry && property.geom
     AND ST_Covers(zone.geometry, property.geom)
     AND (zone.effective_date IS NULL OR zone.effective_date <= requested_as_of_date)
  )
  INSERT INTO property_flood_risk (
    property_id, flood_zone_id, zone_code, in_special_flood_hazard_area,
    annual_probability, risk_score, effective_date, calculated_at
  )
  SELECT property_id, flood_zone_id, zone_code, in_special_flood_hazard_area,
         CASE WHEN in_special_flood_hazard_area THEN 0.010000 ELSE NULL END,
         risk_score, effective_date, clock_timestamp()
  FROM candidates
  WHERE match_rank = 1;
  GET DIAGNOSTICS flood_count = ROW_COUNT;

  DELETE FROM property_hazard_exposures exposure
  WHERE exposure.property_id IN (
    SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(requested_property_ids)
  );

  WITH requested AS (
    SELECT DISTINCT value::uuid AS property_id
    FROM jsonb_array_elements_text(requested_property_ids)
  ),
  candidates AS (
    SELECT property.property_id, zone.hazard_zone_id, zone.hazard_type, zone.severity,
           ST_Covers(zone.geometry, property.geom) AS intersects_zone,
           (ST_Distance(property.geog, zone.geometry::geography) / 1609.344)::numeric(8,4)
             AS distance_miles,
           GREATEST(
             0,
             LEAST(
               1,
               COALESCE(zone.risk_score, 0.5000)
               * CASE
                   WHEN ST_Covers(zone.geometry, property.geom) THEN 1
                   ELSE 1 - ST_Distance(
                     property.geog, zone.geometry::geography
                   ) / 16093.44
                 END
             )
           )::numeric(5,4) AS exposure_score
    FROM requested
    JOIN properties property
      ON property.property_id = requested.property_id
     AND property.record_status = 'active'
     AND property.geom IS NOT NULL
     AND property.geog IS NOT NULL
    JOIN hazard_zones zone
      ON (zone.county_id IS NULL OR zone.county_id = property.county_id)
     AND zone.geometry && ST_Expand(property.geom, 0.30)
     AND ST_DWithin(property.geog, zone.geometry::geography, 16093.44)
     AND (zone.effective_date IS NULL OR zone.effective_date <= requested_as_of_date)
  )
  INSERT INTO property_hazard_exposures (
    property_id, hazard_zone_id, hazard_type, severity, exposure_score,
    distance_to_zone_miles, intersects_zone, calculated_at
  )
  SELECT property_id, hazard_zone_id, hazard_type, severity, exposure_score,
         distance_miles, intersects_zone, clock_timestamp()
  FROM candidates;
  GET DIAGNOSTICS hazard_count = ROW_COUNT;

  DELETE FROM property_environmental_risks risk
  WHERE risk.property_id IN (
    SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(requested_property_ids)
  );

  WITH requested AS (
    SELECT DISTINCT value::uuid AS property_id
    FROM jsonb_array_elements_text(requested_property_ids)
  ),
  candidates AS (
    SELECT property.property_id, site.environmental_site_id,
           site.site_type AS risk_type,
           (ST_Distance(property.geog, site.geom::geography) / 1609.344)::numeric(8,4)
             AS distance_miles,
           GREATEST(
             0,
             LEAST(
               1,
               (1 - ST_Distance(property.geog, site.geom::geography) / 8046.72)
               * CASE lower(site.site_type)
                   WHEN 'superfund' THEN 1.0000
                   WHEN 'hazardous_waste' THEN 0.9000
                   WHEN 'brownfield' THEN 0.7000
                   ELSE 0.5000
                 END
             )
           )::numeric(5,4) AS risk_score,
           jsonb_build_object(
             'site_name', site.site_name, 'site_type', site.site_type,
             'regulatory_program', site.regulatory_program, 'status', site.status
           ) AS evidence
    FROM requested
    JOIN properties property
      ON property.property_id = requested.property_id
     AND property.record_status = 'active'
     AND property.geom IS NOT NULL
     AND property.geog IS NOT NULL
    JOIN environmental_sites site
      ON (site.county_id IS NULL OR site.county_id = property.county_id)
     AND site.geom IS NOT NULL
     AND site.geom && ST_Expand(property.geom, 0.15)
     AND ST_DWithin(property.geog, site.geom::geography, 8046.72)
  )
  INSERT INTO property_environmental_risks (
    property_id, environmental_site_id, risk_type, distance_miles,
    risk_score, severity, evidence, calculated_at
  )
  SELECT property_id, environmental_site_id, risk_type, distance_miles, risk_score,
         CASE
           WHEN risk_score >= 0.7500 THEN 'high'
           WHEN risk_score >= 0.4000 THEN 'medium'
           ELSE 'low'
         END,
         evidence, clock_timestamp()
  FROM candidates;
  GET DIAGNOSTICS environmental_count = ROW_COUNT;

  RETURN QUERY SELECT flood_count, hazard_count, environmental_count;
END;
$$;

REVOKE ALL ON FUNCTION enrich_property_environmental_risks_batch(jsonb, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION enrich_property_environmental_risks_batch(jsonb, date)
  TO eagleeye_ingestion;

COMMIT;
