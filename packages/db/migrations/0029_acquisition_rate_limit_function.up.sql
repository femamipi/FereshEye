BEGIN;

CREATE OR REPLACE FUNCTION reserve_source_acquisition_rate_slot(requested_data_source_id uuid)
RETURNS double precision
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  interval_milliseconds double precision;
  reserved_at timestamptz;
BEGIN
  SELECT 60000.0 / rate_limit_per_minute
  INTO interval_milliseconds
  FROM source_acquisition_configs
  WHERE data_source_id = requested_data_source_id
    AND approval_status = 'approved'
    AND enabled;

  IF interval_milliseconds IS NULL THEN
    RAISE EXCEPTION 'Source is not approved and enabled for rate-limit reservation';
  END IF;

  INSERT INTO source_acquisition_rate_limits (
    data_source_id, next_request_at, updated_at
  )
  VALUES (
    requested_data_source_id,
    clock_timestamp() + make_interval(secs => interval_milliseconds / 1000),
    clock_timestamp()
  )
  ON CONFLICT (data_source_id) DO UPDATE
  SET next_request_at =
        GREATEST(
          source_acquisition_rate_limits.next_request_at,
          clock_timestamp()
        ) + make_interval(secs => interval_milliseconds / 1000),
      updated_at = clock_timestamp()
  RETURNING
    next_request_at - make_interval(secs => interval_milliseconds / 1000)
  INTO reserved_at;

  RETURN GREATEST(
    0,
    EXTRACT(EPOCH FROM (reserved_at - clock_timestamp())) * 1000
  )::double precision;
END;
$$;

REVOKE ALL ON FUNCTION reserve_source_acquisition_rate_slot(uuid) FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE source_acquisition_rate_limits FROM eagleeye_ingestion;
GRANT EXECUTE ON FUNCTION reserve_source_acquisition_rate_slot(uuid) TO eagleeye_ingestion;

COMMIT;
