BEGIN;

CREATE OR REPLACE FUNCTION assign_property_schools_batch(requested_property_ids jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  assigned_count integer;
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF jsonb_typeof(requested_property_ids) <> 'array'
     OR jsonb_array_length(requested_property_ids) > 1000 THEN
    RAISE EXCEPTION 'school assignment batch must contain at most 1000 property identifiers';
  END IF;

  DELETE FROM property_school_assignments assignment
  WHERE assignment.property_id IN (
    SELECT DISTINCT value::uuid
    FROM jsonb_array_elements_text(requested_property_ids)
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
    SELECT property.property_id,
           school.school_id,
           zone.school_zone_id,
           zone.school_year,
           CASE
             WHEN school.geom IS NULL THEN NULL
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
    JOIN schools school
      ON school.school_id = zone.school_id
     AND (school.county_id IS NULL OR school.county_id = property.county_id)
  ),
  nearest_candidates AS (
    SELECT property.property_id,
           school.school_id,
           NULL::uuid AS school_zone_id,
           concat(
             extract(year FROM current_date)::integer,
             '-',
             (extract(year FROM current_date)::integer + 1)
           ) AS school_year,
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
                      candidate.school_year DESC,
                      candidate.distance_miles NULLS LAST,
                      candidate.school_id
           ) AS assignment_rank
    FROM (
      SELECT * FROM zone_candidates
      UNION ALL
      SELECT * FROM nearest_candidates
    ) candidate
  ),
  selected AS (
    SELECT property_id, school_id, school_zone_id, school_year, distance_miles,
           assignment_method, confidence_score
    FROM ranked
    WHERE assignment_rank = 1
  ),
  assigned AS (
    INSERT INTO property_school_assignments (
      property_id, school_id, school_zone_id, school_year, distance_miles,
      assignment_method, confidence_score
    )
    SELECT selected.property_id, selected.school_id, selected.school_zone_id,
           selected.school_year, selected.distance_miles,
           selected.assignment_method, selected.confidence_score
    FROM selected
    RETURNING property_school_assignment_id
  )
  SELECT count(*)::integer INTO assigned_count FROM assigned;

  RETURN assigned_count;
END;
$$;

REVOKE ALL ON FUNCTION assign_property_schools_batch(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION assign_property_schools_batch(jsonb) TO eagleeye_ingestion;

COMMIT;
