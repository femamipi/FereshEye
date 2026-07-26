BEGIN;

CREATE OR REPLACE FUNCTION mark_raw_record_normalization_failed(
  requested_raw_record_id uuid,
  requested_ingested_at timestamptz,
  requested_error_type text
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
  IF requested_error_type !~ '^[A-Za-z][A-Za-z0-9_.:-]{0,99}$' THEN
    RAISE EXCEPTION 'invalid normalization error type';
  END IF;
  UPDATE raw_source_records
  SET processing_status = 'failed',
      processed_at = clock_timestamp(),
      error_detail = jsonb_build_object('type', requested_error_type)
  WHERE raw_record_id = requested_raw_record_id
    AND ingested_at = requested_ingested_at;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$$;

REVOKE ALL ON FUNCTION
  mark_raw_record_normalization_failed(uuid, timestamptz, text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  mark_raw_record_normalization_failed(uuid, timestamptz, text)
TO eagleeye_ingestion;

COMMIT;
