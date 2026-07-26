BEGIN;

CREATE OR REPLACE FUNCTION assign_property_neighborhoods_batch(requested_property_ids jsonb)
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
    RAISE EXCEPTION 'neighborhood assignment batch must contain at most 1000 property identifiers';
  END IF;

  WITH requested AS (
    SELECT DISTINCT value::uuid AS property_id
    FROM jsonb_array_elements_text(requested_property_ids)
  ),
  candidates AS (
    SELECT property.property_id,
           neighborhood.neighborhood_id,
           row_number() OVER (
             PARTITION BY property.property_id, neighborhood.neighborhood_type
             ORDER BY ST_Area(neighborhood.geometry::geography),
                      neighborhood.neighborhood_id
           ) AS match_rank
    FROM requested
    JOIN properties property
      ON property.property_id = requested.property_id
     AND property.record_status = 'active'
     AND property.geom IS NOT NULL
    JOIN neighborhoods neighborhood
      ON neighborhood.county_id = property.county_id
     AND neighborhood.geometry && property.geom
     AND ST_Covers(neighborhood.geometry, property.geom)
  ),
  selected AS (
    SELECT property_id, neighborhood_id
    FROM candidates
    WHERE match_rank = 1
  ),
  removed AS (
    DELETE FROM property_neighborhoods assignment
    USING requested
    WHERE assignment.property_id = requested.property_id
      AND NOT EXISTS (
        SELECT 1
        FROM selected
        WHERE selected.property_id = assignment.property_id
          AND selected.neighborhood_id = assignment.neighborhood_id
      )
  ),
  assigned AS (
    INSERT INTO property_neighborhoods (
      property_id, neighborhood_id, match_method, confidence_score
    )
    SELECT selected.property_id, selected.neighborhood_id, 'point_in_polygon', 1.0000
    FROM selected
    ON CONFLICT (property_id, neighborhood_id) DO UPDATE
      SET match_method = EXCLUDED.match_method,
          confidence_score = EXCLUDED.confidence_score
    RETURNING property_neighborhood_id
  )
  SELECT count(*)::integer INTO assigned_count FROM assigned;

  RETURN assigned_count;
END;
$$;

REVOKE ALL ON FUNCTION assign_property_neighborhoods_batch(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION assign_property_neighborhoods_batch(jsonb) TO eagleeye_ingestion;

COMMIT;
