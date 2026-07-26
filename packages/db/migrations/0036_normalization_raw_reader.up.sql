BEGIN;

CREATE OR REPLACE FUNCTION list_raw_records_for_normalization(
  requested_ingestion_job_id uuid,
  after_ingested_at timestamptz,
  after_raw_record_id uuid,
  requested_limit integer DEFAULT 250
)
RETURNS TABLE (
  raw_record_id uuid,
  ingested_at timestamptz,
  data_source_id uuid,
  ingestion_job_id uuid,
  source_record_key text,
  source_record_hash text,
  record_type text,
  raw_payload jsonb,
  source_observed_at timestamptz
)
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
  SELECT raw.raw_record_id,
         raw.ingested_at,
         raw.data_source_id,
         raw.ingestion_job_id,
         raw.source_record_key,
         raw.source_record_hash,
         raw.record_type,
         raw.raw_payload,
         raw.source_observed_at
  FROM raw_source_records raw
  WHERE raw.ingestion_job_id = requested_ingestion_job_id
    AND (
      after_ingested_at IS NULL
      OR (raw.ingested_at, raw.raw_record_id) > (after_ingested_at, after_raw_record_id)
    )
  ORDER BY raw.ingested_at, raw.raw_record_id
  LIMIT LEAST(GREATEST(requested_limit, 1), 1000);
END;
$$;

REVOKE ALL ON FUNCTION
  list_raw_records_for_normalization(uuid, timestamptz, uuid, integer)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  list_raw_records_for_normalization(uuid, timestamptz, uuid, integer)
TO eagleeye_ingestion;

COMMIT;
