BEGIN;

ALTER TABLE orchestration_jobs
  ADD COLUMN dispatch_recovery_count smallint NOT NULL DEFAULT 0
    CHECK (dispatch_recovery_count BETWEEN 0 AND 3),
  ADD COLUMN last_dispatched_at timestamptz;

CREATE INDEX idx_orchestration_jobs_dispatch_recovery
  ON orchestration_jobs(last_dispatched_at, available_at, orchestration_job_id)
  WHERE status IN ('queued', 'retry_scheduled');

CREATE INDEX idx_orchestration_outbox_published_retention
  ON orchestration_outbox(published_at, orchestration_outbox_id)
  WHERE status = 'published';

ALTER TABLE orchestration_job_replays
  DROP CONSTRAINT orchestration_job_replays_orchestration_job_id_fkey,
  ADD CONSTRAINT orchestration_job_replays_orchestration_job_id_fkey
    FOREIGN KEY (orchestration_job_id)
    REFERENCES orchestration_jobs(orchestration_job_id)
    ON DELETE RESTRICT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_orchestration_operator'
  ) THEN
    CREATE ROLE eagleeye_orchestration_operator
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END;
$$;

REVOKE INSERT ON TABLE orchestration_job_replays FROM eagleeye_ingestion;
REVOKE UPDATE (max_attempts) ON orchestration_jobs FROM eagleeye_ingestion;
GRANT UPDATE (dispatch_recovery_count, last_dispatched_at)
  ON orchestration_jobs TO eagleeye_ingestion;

CREATE FUNCTION replay_orchestration_dead_letter(
  target_job_id uuid,
  additional_attempt_budget integer,
  replay_reason text,
  requested_available_at timestamptz DEFAULT NULL
)
RETURNS TABLE (
  requested_by text,
  prior_attempt_count integer,
  resulting_max_attempts integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  replay_actor text := session_user;
  prior_count integer;
  resulting_budget integer;
  available_timestamp timestamptz := COALESCE(requested_available_at, clock_timestamp());
BEGIN
  IF NOT pg_has_role(session_user, 'eagleeye_orchestration_operator', 'member') THEN
    RAISE EXCEPTION 'orchestration operator membership is required'
      USING ERRCODE = '42501';
  END IF;
  IF additional_attempt_budget NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'additional attempt budget must be between 1 and 20'
      USING ERRCODE = '22023';
  END IF;
  IF length(btrim(replay_reason)) NOT BETWEEN 10 AND 500 THEN
    RAISE EXCEPTION 'replay reason must contain between 10 and 500 characters'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.orchestration_jobs
  SET status = 'queued',
      max_attempts = attempt_count + additional_attempt_budget,
      available_at = available_timestamp,
      completed_at = NULL,
      dispatch_recovery_count = 0,
      last_dispatched_at = NULL,
      updated_at = clock_timestamp()
  WHERE orchestration_job_id = target_job_id
    AND status = 'dead_lettered'
    AND attempt_count + additional_attempt_budget <= 20
  RETURNING attempt_count, max_attempts
  INTO prior_count, resulting_budget;

  IF prior_count IS NULL THEN
    RAISE EXCEPTION 'dead-lettered job was not found or replay exceeds attempt limit'
      USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.orchestration_job_replays (
    orchestration_job_id,
    requested_by,
    reason,
    prior_attempt_count,
    additional_attempts
  )
  VALUES (
    target_job_id,
    replay_actor,
    btrim(replay_reason),
    prior_count,
    additional_attempt_budget
  );

  INSERT INTO public.orchestration_outbox (
    orchestration_job_id,
    message_type,
    available_at
  )
  VALUES (target_job_id, 'acquisition.run', available_timestamp);

  RETURN QUERY SELECT replay_actor, prior_count, resulting_budget;
END;
$$;

CREATE FUNCTION purge_published_orchestration_outbox(
  retention_days integer,
  maximum_rows integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  IF retention_days NOT BETWEEN 1 AND 3650 THEN
    RAISE EXCEPTION 'retention days must be between 1 and 3650'
      USING ERRCODE = '22023';
  END IF;
  IF maximum_rows NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'maximum rows must be between 1 and 10000'
      USING ERRCODE = '22023';
  END IF;

  WITH purgeable AS (
    SELECT orchestration_outbox_id
    FROM public.orchestration_outbox
    WHERE status = 'published'
      AND published_at < clock_timestamp() - make_interval(days => retention_days)
    ORDER BY published_at, orchestration_outbox_id
    FOR UPDATE SKIP LOCKED
    LIMIT maximum_rows
  )
  DELETE FROM public.orchestration_outbox target
  USING purgeable
  WHERE target.orchestration_outbox_id = purgeable.orchestration_outbox_id;

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION replay_orchestration_dead_letter(uuid, integer, text, timestamptz)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION purge_published_orchestration_outbox(integer, integer)
  FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO eagleeye_orchestration_operator;
GRANT EXECUTE ON FUNCTION replay_orchestration_dead_letter(uuid, integer, text, timestamptz)
  TO eagleeye_orchestration_operator;
GRANT EXECUTE ON FUNCTION purge_published_orchestration_outbox(integer, integer)
  TO eagleeye_ingestion;

COMMIT;
