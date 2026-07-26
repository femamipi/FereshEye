BEGIN;

CREATE OR REPLACE FUNCTION enrich_property_coordinates_batch(requested_property_ids jsonb)
RETURNS TABLE (property_id uuid, coordinate_method text, canonical_updated boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER') THEN
    RAISE EXCEPTION 'ingestion role membership is required';
  END IF;
  IF jsonb_typeof(requested_property_ids) <> 'array'
     OR jsonb_array_length(requested_property_ids) > 1000 THEN
    RAISE EXCEPTION 'coordinate enrichment batch must contain at most 1000 property identifiers';
  END IF;

  RETURN QUERY
  WITH requested AS (
    SELECT DISTINCT value::uuid AS property_id
    FROM jsonb_array_elements_text(requested_property_ids)
  ),
  raw_coordinate_evidence AS (
    SELECT link.property_id,
           CASE
             WHEN raw.raw_payload->>'latitude' ~ '^-?([0-9]+(\.[0-9]+)?|\.[0-9]+)$'
               THEN (raw.raw_payload->>'latitude')::numeric
             WHEN raw.raw_payload->>'lat' ~ '^-?([0-9]+(\.[0-9]+)?|\.[0-9]+)$'
               THEN (raw.raw_payload->>'lat')::numeric
           END AS latitude,
           CASE
             WHEN raw.raw_payload->>'longitude' ~ '^-?([0-9]+(\.[0-9]+)?|\.[0-9]+)$'
               THEN (raw.raw_payload->>'longitude')::numeric
             WHEN raw.raw_payload->>'lon' ~ '^-?([0-9]+(\.[0-9]+)?|\.[0-9]+)$'
               THEN (raw.raw_payload->>'lon')::numeric
             WHEN raw.raw_payload->>'lng' ~ '^-?([0-9]+(\.[0-9]+)?|\.[0-9]+)$'
               THEN (raw.raw_payload->>'lng')::numeric
           END AS longitude,
           COALESCE(raw.source_observed_at, raw.ingested_at) AS observed_at,
           raw.data_source_id,
           raw.raw_record_id,
           raw.ingested_at AS raw_record_ingested_at
    FROM requested
    JOIN canonical_property_source_links link
      ON link.property_id = requested.property_id
    JOIN raw_source_records raw
      ON raw.raw_record_id = link.raw_record_id
     AND raw.ingested_at = link.raw_record_ingested_at
  ),
  valid_raw_coordinates AS (
    SELECT DISTINCT ON (candidate.property_id) candidate.*
    FROM raw_coordinate_evidence candidate
    WHERE candidate.latitude BETWEEN -90 AND 90
      AND candidate.longitude BETWEEN -180 AND 180
    ORDER BY candidate.property_id, candidate.observed_at DESC, candidate.raw_record_id
  ),
  selected AS (
    SELECT requested.property_id,
           COALESCE(raw.latitude, ST_Y(parcel.centroid))::numeric(10,7) AS latitude,
           COALESCE(raw.longitude, ST_X(parcel.centroid))::numeric(10,7) AS longitude,
           CASE
             WHEN raw.property_id IS NOT NULL THEN 'source_coordinate'
             ELSE 'parcel_centroid'
           END AS coordinate_method,
           CASE
             WHEN raw.property_id IS NOT NULL THEN 0.9500::numeric
             ELSE LEAST(COALESCE(parcel.source_confidence_score, 0.9000), 0.9000)
           END AS confidence_score,
           COALESCE(raw.observed_at, parcel.updated_at) AS observed_at,
           COALESCE(raw.data_source_id, parcel.data_source_id) AS data_source_id,
           raw.raw_record_id,
           raw.raw_record_ingested_at
    FROM requested
    JOIN properties property ON property.property_id = requested.property_id
    LEFT JOIN valid_raw_coordinates raw ON raw.property_id = requested.property_id
    LEFT JOIN parcels parcel ON parcel.parcel_id = property.parcel_id
    WHERE property.record_status = 'active'
      AND (
        raw.property_id IS NOT NULL
        OR (
          parcel.centroid IS NOT NULL
          AND ST_SRID(parcel.centroid) = 4326
          AND GeometryType(parcel.centroid) = 'POINT'
          AND ST_IsValid(parcel.centroid)
        )
      )
  ),
  observations AS (
    INSERT INTO property_coordinate_observations (
      property_id, coordinate_method, latitude, longitude, geom, geog,
      confidence_score, observed_at, data_source_id, raw_record_id,
      raw_record_ingested_at
    )
    SELECT selected.property_id, selected.coordinate_method, selected.latitude,
           selected.longitude,
           ST_SetSRID(ST_MakePoint(selected.longitude, selected.latitude), 4326),
           ST_SetSRID(ST_MakePoint(selected.longitude, selected.latitude), 4326)::geography,
           selected.confidence_score, selected.observed_at, selected.data_source_id,
           selected.raw_record_id, selected.raw_record_ingested_at
    FROM selected
    ON CONFLICT DO NOTHING
    RETURNING property_coordinate_observations.property_id
  ),
  canonical AS (
    UPDATE properties property
    SET latitude = selected.latitude,
        longitude = selected.longitude,
        geom = ST_SetSRID(ST_MakePoint(selected.longitude, selected.latitude), 4326),
        geog = ST_SetSRID(ST_MakePoint(selected.longitude, selected.latitude), 4326)::geography,
        canonical_coordinate_observed_at = selected.observed_at,
        canonical_coordinate_method = selected.coordinate_method,
        updated_at = clock_timestamp()
    FROM selected
    WHERE property.property_id = selected.property_id
      AND (
        property.canonical_coordinate_observed_at IS NULL
        OR selected.observed_at > property.canonical_coordinate_observed_at
        OR (
          selected.observed_at = property.canonical_coordinate_observed_at
          AND selected.coordinate_method = 'source_coordinate'
          AND property.canonical_coordinate_method <> 'source_coordinate'
        )
      )
    RETURNING property.property_id
  )
  SELECT selected.property_id,
         selected.coordinate_method,
         canonical.property_id IS NOT NULL
  FROM selected
  LEFT JOIN canonical ON canonical.property_id = selected.property_id
  ORDER BY selected.property_id;
END;
$$;

REVOKE ALL ON FUNCTION enrich_property_coordinates_batch(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION enrich_property_coordinates_batch(jsonb) TO eagleeye_ingestion;

COMMIT;
