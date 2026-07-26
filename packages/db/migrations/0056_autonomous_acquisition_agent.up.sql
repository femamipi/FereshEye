DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_agent') THEN
    CREATE ROLE eagleeye_agent
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE acquisition_agent_cycles (
  agent_cycle_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingestion_job_id uuid NOT NULL UNIQUE,
  data_source_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
  worker_id text NOT NULL CHECK (worker_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  lease_generation bigint NOT NULL DEFAULT 1 CHECK (lease_generation > 0),
  lease_expires_at timestamptz NOT NULL,
  properties_read integer NOT NULL DEFAULT 0 CHECK (properties_read >= 0),
  properties_succeeded integer NOT NULL DEFAULT 0 CHECK (properties_succeeded >= 0),
  properties_partial integer NOT NULL DEFAULT 0 CHECK (properties_partial >= 0),
  properties_failed integer NOT NULL DEFAULT 0 CHECK (properties_failed >= 0),
  alert_candidates integer NOT NULL DEFAULT 0 CHECK (alert_candidates >= 0),
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code ~ '^[a-z][a-z0-9_]{1,99}$'),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (ingestion_job_id, data_source_id)
    REFERENCES ingestion_jobs(ingestion_job_id, data_source_id) ON DELETE RESTRICT,
  CHECK (
    (status = 'running' AND completed_at IS NULL)
    OR (status <> 'running' AND completed_at IS NOT NULL)
  )
);

CREATE TABLE acquisition_agent_property_work (
  agent_property_work_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_cycle_id uuid NOT NULL
    REFERENCES acquisition_agent_cycles(agent_cycle_id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  score_profile_version_id uuid NOT NULL
    REFERENCES score_profile_versions(score_profile_version_id) ON DELETE RESTRICT,
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'retryable', 'succeeded', 'partial', 'failed')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 20),
  worker_id text,
  lease_generation bigint NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  lease_expires_at timestamptz,
  alert_candidate boolean NOT NULL DEFAULT false,
  opportunity_score numeric(6,3)
    CHECK (opportunity_score IS NULL OR opportunity_score BETWEEN 0 AND 100),
  rank_position integer CHECK (rank_position IS NULL OR rank_position > 0),
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code ~ '^[a-z][a-z0-9_]{1,99}$'),
  last_failed_stage text CHECK (last_failed_stage IS NULL OR last_failed_stage IN (
    'arv', 'renovation', 'rental', 'returns', 'competition',
    'market_trend', 'risk', 'score', 'rank'
  )),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (agent_cycle_id, score_profile_version_id, property_id),
  CHECK (
    (status = 'running' AND worker_id IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR status <> 'running'
  )
);

CREATE TABLE acquisition_agent_stage_runs (
  agent_stage_run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_property_work_id uuid NOT NULL
    REFERENCES acquisition_agent_property_work(agent_property_work_id) ON DELETE CASCADE,
  stage_name text NOT NULL CHECK (stage_name IN (
    'arv', 'renovation', 'rental', 'returns', 'competition',
    'market_trend', 'risk', 'score', 'rank'
  )),
  status text NOT NULL CHECK (status IN ('succeeded', 'skipped')),
  output jsonb NOT NULL CHECK (jsonb_typeof(output) = 'object'),
  output_sha256 char(64) NOT NULL CHECK (output_sha256 ~ '^[a-f0-9]{64}$'),
  completed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (agent_property_work_id, stage_name)
);

CREATE TABLE acquisition_agent_alert_outbox (
  agent_alert_outbox_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_property_work_id uuid NOT NULL UNIQUE
    REFERENCES acquisition_agent_property_work(agent_property_work_id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  score_profile_version_id uuid NOT NULL
    REFERENCES score_profile_versions(score_profile_version_id) ON DELETE RESTRICT,
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'published', 'failed')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 20),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_at timestamptz
);

CREATE INDEX idx_agent_cycles_running_lease
  ON acquisition_agent_cycles(lease_expires_at)
  WHERE status = 'running';
CREATE INDEX idx_agent_property_work_claim
  ON acquisition_agent_property_work(agent_cycle_id, status, tenant_id, property_id)
  WHERE status IN ('pending', 'retryable', 'running');
CREATE INDEX idx_agent_property_work_property
  ON acquisition_agent_property_work(tenant_id, property_id, updated_at DESC);
CREATE INDEX idx_agent_property_work_rank
  ON acquisition_agent_property_work(
    agent_cycle_id, tenant_id, score_profile_version_id, opportunity_score DESC
  )
  WHERE opportunity_score IS NOT NULL;
CREATE INDEX idx_agent_alert_outbox_claim
  ON acquisition_agent_alert_outbox(status, available_at, agent_alert_outbox_id)
  WHERE status IN ('pending', 'failed');

CREATE OR REPLACE FUNCTION start_agent_cycle(
  requested_ingestion_job_id uuid,
  requested_data_source_id uuid,
  requested_worker_id text,
  requested_lease_seconds integer
)
RETURNS TABLE (
  agent_cycle_id uuid,
  ingestion_job_id uuid,
  data_source_id uuid,
  lease_generation bigint,
  acquired boolean,
  status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_cycle acquisition_agent_cycles%ROWTYPE;
BEGIN
  IF requested_worker_id !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'
     OR requested_lease_seconds NOT BETWEEN 30 AND 3600 THEN
    RAISE EXCEPTION 'invalid agent cycle claim';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(requested_ingestion_job_id::text, 0));
  IF NOT EXISTS (
    SELECT 1 FROM ingestion_jobs job
    WHERE job.ingestion_job_id = requested_ingestion_job_id
      AND job.data_source_id = requested_data_source_id
      AND job.status IN ('succeeded', 'partial')
  ) OR NOT EXISTS (
    SELECT 1 FROM normalization_runs run
    WHERE run.ingestion_job_id = requested_ingestion_job_id
      AND run.data_source_id = requested_data_source_id
      AND run.status IN ('succeeded', 'partial')
  ) OR NOT EXISTS (
    SELECT 1 FROM spatial_enrichment_runs run
    WHERE run.ingestion_job_id = requested_ingestion_job_id
      AND run.data_source_id = requested_data_source_id
      AND run.status IN ('succeeded', 'partial')
  ) THEN
    RAISE EXCEPTION 'agent prerequisites are incomplete';
  END IF;

  SELECT * INTO selected_cycle FROM acquisition_agent_cycles cycle
  WHERE cycle.ingestion_job_id = requested_ingestion_job_id
  FOR UPDATE;
  IF FOUND AND selected_cycle.status IN ('succeeded', 'partial') THEN
    RETURN QUERY SELECT selected_cycle.agent_cycle_id, selected_cycle.ingestion_job_id,
      selected_cycle.data_source_id, selected_cycle.lease_generation, false,
      selected_cycle.status;
    RETURN;
  END IF;
  IF FOUND AND selected_cycle.status = 'running'
     AND selected_cycle.lease_expires_at >= clock_timestamp() THEN
    RETURN QUERY SELECT selected_cycle.agent_cycle_id, selected_cycle.ingestion_job_id,
      selected_cycle.data_source_id, selected_cycle.lease_generation, false,
      selected_cycle.status;
    RETURN;
  END IF;

  IF NOT FOUND THEN
    INSERT INTO acquisition_agent_cycles (
      ingestion_job_id, data_source_id, status, worker_id, lease_expires_at
    )
    VALUES (
      requested_ingestion_job_id, requested_data_source_id, 'running',
      requested_worker_id,
      clock_timestamp() + make_interval(secs => requested_lease_seconds)
    )
    RETURNING * INTO selected_cycle;

    INSERT INTO acquisition_agent_property_work(
      agent_cycle_id, tenant_id, score_profile_version_id, property_id
    )
    SELECT DISTINCT selected_cycle.agent_cycle_id, version.tenant_id,
      version.score_profile_version_id, link.property_id
    FROM raw_source_records raw
    JOIN canonical_property_source_links link
      ON link.raw_record_id = raw.raw_record_id
     AND link.raw_record_ingested_at = raw.ingested_at
    CROSS JOIN score_profile_versions version
    JOIN score_profiles profile
      ON profile.score_profile_id = version.score_profile_id
     AND profile.tenant_id = version.tenant_id
    WHERE raw.ingestion_job_id = requested_ingestion_job_id
      AND link.property_id IS NOT NULL
      AND link.match_decision IN ('matched', 'new')
      AND version.activated_at IS NOT NULL
      AND version.retired_at IS NULL
      AND profile.is_default;
  ELSE
    UPDATE acquisition_agent_cycles cycle
    SET status = 'running',
        worker_id = requested_worker_id,
        lease_generation = cycle.lease_generation + 1,
        lease_expires_at = clock_timestamp() + make_interval(secs => requested_lease_seconds),
        completed_at = NULL,
        last_error_code = NULL,
        updated_at = clock_timestamp()
    WHERE cycle.agent_cycle_id = selected_cycle.agent_cycle_id
    RETURNING * INTO selected_cycle;
    UPDATE acquisition_agent_property_work work
    SET status = 'pending', worker_id = NULL, lease_expires_at = NULL,
        completed_at = NULL, updated_at = clock_timestamp()
    WHERE work.agent_cycle_id = selected_cycle.agent_cycle_id
      AND (
        work.status = 'retryable'
        OR (work.status = 'running' AND work.lease_expires_at < clock_timestamp())
      );
    UPDATE acquisition_agent_property_work work
    SET status = 'failed', last_error_code = 'attempt_budget_exhausted',
        completed_at = clock_timestamp(), updated_at = clock_timestamp()
    WHERE work.agent_cycle_id = selected_cycle.agent_cycle_id
      AND work.status = 'retryable'
      AND work.attempt_count >= 20;
  END IF;
  UPDATE acquisition_agent_cycles cycle
  SET properties_read = (
    SELECT count(*) FROM acquisition_agent_property_work work
    WHERE work.agent_cycle_id = selected_cycle.agent_cycle_id
  )
  WHERE cycle.agent_cycle_id = selected_cycle.agent_cycle_id;
  RETURN QUERY SELECT selected_cycle.agent_cycle_id, selected_cycle.ingestion_job_id,
    selected_cycle.data_source_id, selected_cycle.lease_generation, true,
    selected_cycle.status;
END;
$$;

CREATE OR REPLACE FUNCTION claim_agent_property_work(
  requested_cycle_id uuid,
  requested_worker_id text,
  requested_cycle_generation bigint,
  requested_limit integer,
  requested_lease_seconds integer
)
RETURNS TABLE (
  agent_property_work_id uuid,
  agent_cycle_id uuid,
  tenant_id uuid,
  score_profile_version_id uuid,
  property_id uuid,
  lease_generation bigint
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH cycle_guard AS MATERIALIZED (
    SELECT 1
    FROM acquisition_agent_cycles cycle
    WHERE cycle.agent_cycle_id = requested_cycle_id
      AND cycle.status = 'running'
      AND cycle.worker_id = requested_worker_id
      AND cycle.lease_generation = requested_cycle_generation
      AND cycle.lease_expires_at >= clock_timestamp()
      AND requested_limit BETWEEN 1 AND 1000
      AND requested_lease_seconds BETWEEN 30 AND 3600
  ),
  candidates AS MATERIALIZED (
    SELECT work.agent_property_work_id
    FROM acquisition_agent_property_work work
    CROSS JOIN cycle_guard
    WHERE work.agent_cycle_id = requested_cycle_id
      AND (
        work.status = 'pending'
        OR (work.status = 'running' AND work.lease_expires_at < clock_timestamp())
      )
      AND work.attempt_count < 20
    ORDER BY work.tenant_id, work.property_id
    FOR UPDATE OF work SKIP LOCKED
    LIMIT requested_limit
  )
  UPDATE acquisition_agent_property_work work
  SET status = 'running',
      attempt_count = work.attempt_count + 1,
      worker_id = requested_worker_id,
      lease_generation = work.lease_generation + 1,
      lease_expires_at = clock_timestamp() + make_interval(secs => requested_lease_seconds),
      started_at = COALESCE(work.started_at, clock_timestamp()),
      updated_at = clock_timestamp()
  FROM candidates
  WHERE work.agent_property_work_id = candidates.agent_property_work_id
  RETURNING work.agent_property_work_id, work.agent_cycle_id, work.tenant_id,
    work.score_profile_version_id, work.property_id, work.lease_generation;
$$;

CREATE OR REPLACE FUNCTION renew_agent_property_work(
  requested_work_id uuid,
  requested_work_generation bigint,
  requested_worker_id text,
  requested_lease_seconds integer
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE acquisition_agent_property_work work
  SET lease_expires_at = clock_timestamp() + make_interval(secs => requested_lease_seconds),
      updated_at = clock_timestamp()
  WHERE work.agent_property_work_id = requested_work_id
    AND work.status = 'running'
    AND work.worker_id = requested_worker_id
    AND work.lease_generation = requested_work_generation
    AND work.lease_expires_at >= clock_timestamp()
    AND requested_lease_seconds BETWEEN 30 AND 3600
  RETURNING true;
$$;

CREATE OR REPLACE FUNCTION record_agent_stage(
  requested_work_id uuid,
  requested_work_generation bigint,
  requested_worker_id text,
  requested_stage_name text,
  requested_status text,
  requested_output jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  requested_hash text;
  existing acquisition_agent_stage_runs%ROWTYPE;
  stage_index integer;
BEGIN
  IF requested_stage_name NOT IN (
       'arv', 'renovation', 'rental', 'returns', 'competition',
       'market_trend', 'risk', 'score', 'rank'
     )
     OR requested_status NOT IN ('succeeded', 'skipped')
     OR jsonb_typeof(requested_output) <> 'object'
     OR octet_length(requested_output::text) > 65536 THEN
    RAISE EXCEPTION 'invalid agent stage result';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM acquisition_agent_property_work work
    WHERE work.agent_property_work_id = requested_work_id
      AND work.status = 'running'
      AND work.worker_id = requested_worker_id
      AND work.lease_generation = requested_work_generation
      AND work.lease_expires_at >= clock_timestamp()
  ) THEN RAISE EXCEPTION 'agent property lease was lost'; END IF;
  SELECT * INTO existing FROM acquisition_agent_stage_runs
  WHERE agent_property_work_id = requested_work_id
    AND stage_name = requested_stage_name;
  requested_hash := encode(digest(convert_to(requested_output::text, 'UTF8'), 'sha256'), 'hex');
  IF FOUND THEN
    IF existing.status IS DISTINCT FROM requested_status
       OR existing.output_sha256 IS DISTINCT FROM requested_hash THEN
      RAISE EXCEPTION 'agent stage idempotency collision';
    END IF;
    RETURN;
  END IF;
  stage_index := array_position(
    ARRAY['arv','renovation','rental','returns','competition','market_trend','risk','score','rank'],
    requested_stage_name
  );
  IF (
    SELECT count(*) FROM acquisition_agent_stage_runs stage
    WHERE stage.agent_property_work_id = requested_work_id
  ) <> stage_index - 1 THEN
    RAISE EXCEPTION 'agent stages must be recorded in order';
  END IF;
  INSERT INTO acquisition_agent_stage_runs (
    agent_property_work_id, stage_name, status, output, output_sha256
  )
  VALUES (
    requested_work_id, requested_stage_name, requested_status, requested_output, requested_hash
  )
  ON CONFLICT (agent_property_work_id, stage_name) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO existing FROM acquisition_agent_stage_runs
    WHERE agent_property_work_id = requested_work_id
      AND stage_name = requested_stage_name;
    IF existing.status IS DISTINCT FROM requested_status
       OR existing.output_sha256 IS DISTINCT FROM requested_hash THEN
      RAISE EXCEPTION 'agent stage idempotency collision';
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION complete_agent_property_work(
  requested_work_id uuid,
  requested_work_generation bigint,
  requested_worker_id text,
  requested_status text,
  requested_alert_candidate boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_tenant_id uuid;
  selected_profile_version_id uuid;
  selected_property_id uuid;
BEGIN
  IF requested_status NOT IN ('succeeded', 'partial') OR (
    SELECT count(*) FROM acquisition_agent_stage_runs stage
    WHERE stage.agent_property_work_id = requested_work_id
  ) <> 9 THEN RAISE EXCEPTION 'agent property work is incomplete'; END IF;
  UPDATE acquisition_agent_property_work work
  SET status = requested_status, alert_candidate = requested_alert_candidate,
      opportunity_score = (
        SELECT (stage.output->>'score')::numeric
        FROM acquisition_agent_stage_runs stage
        WHERE stage.agent_property_work_id = requested_work_id
          AND stage.stage_name = 'rank'
          AND stage.output ? 'score'
      ),
      lease_expires_at = NULL, completed_at = clock_timestamp(),
      updated_at = clock_timestamp()
  WHERE work.agent_property_work_id = requested_work_id
    AND work.status = 'running'
    AND work.worker_id = requested_worker_id
    AND work.lease_generation = requested_work_generation
    AND work.lease_expires_at >= clock_timestamp()
  RETURNING work.tenant_id, work.score_profile_version_id, work.property_id
    INTO selected_tenant_id, selected_profile_version_id, selected_property_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'agent property lease was lost'; END IF;
  IF requested_alert_candidate THEN
    INSERT INTO acquisition_agent_alert_outbox(
      agent_property_work_id, tenant_id, score_profile_version_id, property_id
    )
    VALUES (
      requested_work_id, selected_tenant_id, selected_profile_version_id,
      selected_property_id
    )
    ON CONFLICT (agent_property_work_id) DO NOTHING;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION resolve_agent_intelligence_stage(
  requested_work_id uuid,
  requested_work_generation bigint,
  requested_worker_id text,
  requested_stage_name text,
  requested_as_of timestamptz
)
RETURNS TABLE(status text, output jsonb, reason_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_work acquisition_agent_property_work%ROWTYPE;
  selected_output jsonb;
BEGIN
  IF requested_as_of > clock_timestamp()
     OR requested_stage_name NOT IN (
       'arv', 'renovation', 'rental', 'returns', 'competition',
       'market_trend', 'risk', 'score', 'rank'
     ) THEN RAISE EXCEPTION 'invalid agent stage resolution'; END IF;
  SELECT * INTO selected_work FROM acquisition_agent_property_work work
  WHERE work.agent_property_work_id = requested_work_id
    AND work.status = 'running'
    AND work.lease_generation = requested_work_generation
    AND work.worker_id = requested_worker_id
    AND work.lease_expires_at >= clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'agent property lease was lost'; END IF;

  CASE requested_stage_name
    WHEN 'arv' THEN
      SELECT jsonb_build_object(
        'valuationId', valuation.valuation_id,
        'estimate', valuation.estimated_value,
        'low', valuation.low_value,
        'high', valuation.high_value,
        'confidence', valuation.confidence_score,
        'valuationDate', valuation.valuation_date
      ) INTO selected_output
      FROM valuations valuation
      WHERE valuation.property_id = selected_work.property_id
        AND valuation.valuation_type = 'arv'
        AND valuation.valuation_date <= requested_as_of::date
      ORDER BY valuation.valuation_date DESC, valuation.created_at DESC
      LIMIT 1;
    WHEN 'renovation' THEN
      SELECT jsonb_build_object(
        'renovationEstimateId', estimate.vision_renovation_estimate_id,
        'estimate', estimate.estimated_cost,
        'low', estimate.low_cost,
        'high', estimate.high_cost,
        'confidence', estimate.confidence_score,
        'riskLevel', estimate.risk_level,
        'humanReviewRequired', estimate.human_review_required
      ) INTO selected_output
      FROM vision_renovation_estimates estimate
      WHERE estimate.property_id = selected_work.property_id
        AND (estimate.tenant_id IS NULL OR estimate.tenant_id = selected_work.tenant_id)
        AND estimate.estimate_date <= requested_as_of::date
      ORDER BY (estimate.tenant_id IS NOT NULL) DESC, estimate.estimate_date DESC,
        estimate.created_at DESC
      LIMIT 1;
    WHEN 'rental' THEN
      SELECT jsonb_build_object(
        'rentEstimateId', estimate.rent_estimate_id,
        'monthlyRent', estimate.monthly_rent_estimate,
        'low', estimate.low_rent,
        'high', estimate.high_rent,
        'confidence', estimate.confidence_score
      ) INTO selected_output
      FROM rent_estimates estimate
      WHERE estimate.property_id = selected_work.property_id
        AND estimate.estimate_date <= requested_as_of::date
      ORDER BY estimate.estimate_date DESC, estimate.created_at DESC
      LIMIT 1;
    WHEN 'returns' THEN
      SELECT jsonb_build_object(
        'recommendationId', recommendation.investment_recommendation_id,
        'strategy', recommendation.strategy,
        'decision', recommendation.decision,
        'recommendedOffer', recommendation.recommended_offer,
        'expectedReturn', recommendation.expected_return,
        'confidence', recommendation.confidence_score
      ) INTO selected_output
      FROM investment_recommendations recommendation
      WHERE recommendation.property_id = selected_work.property_id
        AND recommendation.tenant_id = selected_work.tenant_id
        AND recommendation.created_at <= requested_as_of
      ORDER BY recommendation.created_at DESC
      LIMIT 1;
    WHEN 'competition' THEN
      SELECT jsonb_build_object(
        'competitionPredictionId', prediction.competition_prediction_id,
        'score', prediction.score,
        'confidence', prediction.confidence_score,
        'level', prediction.level
      ) INTO selected_output
      FROM competition_predictions prediction
      WHERE prediction.property_id = selected_work.property_id
        AND prediction.tenant_id = selected_work.tenant_id
        AND prediction.evidence_as_of <= requested_as_of
      ORDER BY prediction.evidence_as_of DESC, prediction.predicted_at DESC
      LIMIT 1;
    WHEN 'market_trend' THEN
      SELECT jsonb_build_object(
        'marketTrendPredictionId', prediction.market_trend_prediction_id,
        'score', prediction.score,
        'confidence', prediction.confidence_score,
        'direction', prediction.direction
      ) INTO selected_output
      FROM market_trend_predictions prediction
      WHERE prediction.property_id = selected_work.property_id
        AND prediction.tenant_id = selected_work.tenant_id
        AND prediction.evidence_as_of <= requested_as_of
      ORDER BY prediction.evidence_as_of DESC, prediction.predicted_at DESC
      LIMIT 1;
    WHEN 'risk' THEN
      SELECT jsonb_build_object(
        'riskAssessmentId', risk.risk_assessment_id,
        'score', risk.overall_risk_score,
        'assessedAt', risk.assessed_at
      ) INTO selected_output
      FROM risk_assessments risk
      WHERE risk.property_id = selected_work.property_id
        AND risk.tenant_id = selected_work.tenant_id
        AND risk.assessed_at <= requested_as_of
      ORDER BY risk.assessed_at DESC
      LIMIT 1;
    WHEN 'score' THEN
      SELECT jsonb_build_object(
        'propertyScoreId', score.property_score_id,
        'score', score.unified_score,
        'confidence', score.confidence_score,
        'decision', score.decision,
        'scoredAt', score.scored_at
      ) INTO selected_output
      FROM property_scores score
      WHERE score.property_id = selected_work.property_id
        AND score.tenant_id = selected_work.tenant_id
        AND score.score_profile_version_id = selected_work.score_profile_version_id
        AND score.scored_at <= requested_as_of
      ORDER BY score.scored_at DESC
      LIMIT 1;
    WHEN 'rank' THEN
      SELECT jsonb_build_object(
        'propertyScoreId', score.property_score_id,
        'score', score.unified_score,
        'confidence', score.confidence_score,
        'decision', score.decision,
        'alertCandidate',
          score.decision = 'pursue'
          AND score.confidence_score >= version.minimum_confidence
          AND score.unified_score >= version.review_threshold
      ) INTO selected_output
      FROM property_scores score
      JOIN score_profile_versions version
        ON version.score_profile_version_id = score.score_profile_version_id
      WHERE score.property_id = selected_work.property_id
        AND score.tenant_id = selected_work.tenant_id
        AND score.score_profile_version_id = selected_work.score_profile_version_id
        AND score.scored_at <= requested_as_of
      ORDER BY score.scored_at DESC
      LIMIT 1;
  END CASE;

  IF selected_output IS NULL THEN
    status := 'skipped';
    output := '{}'::jsonb;
    reason_code := 'missing_' || requested_stage_name;
  ELSE
    status := 'succeeded';
    output := selected_output;
    reason_code := NULL;
  END IF;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION fail_agent_property_work(
  requested_work_id uuid,
  requested_work_generation bigint,
  requested_worker_id text,
  requested_stage_name text,
  requested_error_code text,
  requested_retryable boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF requested_error_code !~ '^[a-z][a-z0-9_]{1,99}$'
     OR requested_stage_name NOT IN (
       'arv', 'renovation', 'rental', 'returns', 'competition',
       'market_trend', 'risk', 'score', 'rank'
     ) THEN
    RAISE EXCEPTION 'invalid agent error code';
  END IF;
  UPDATE acquisition_agent_property_work work
  SET status = CASE WHEN requested_retryable THEN 'retryable' ELSE 'failed' END,
      last_error_code = requested_error_code, lease_expires_at = NULL,
      last_failed_stage = requested_stage_name,
      completed_at = CASE WHEN requested_retryable THEN NULL ELSE clock_timestamp() END,
      updated_at = clock_timestamp()
  WHERE work.agent_property_work_id = requested_work_id
    AND work.status = 'running'
    AND work.worker_id = requested_worker_id
    AND work.lease_generation = requested_work_generation;
  IF NOT FOUND THEN RAISE EXCEPTION 'agent property lease was lost'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION renew_agent_cycle(
  requested_cycle_id uuid,
  requested_cycle_generation bigint,
  requested_worker_id text,
  requested_lease_seconds integer
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE acquisition_agent_cycles cycle
  SET lease_expires_at = clock_timestamp() + make_interval(secs => requested_lease_seconds),
      updated_at = clock_timestamp()
  WHERE cycle.agent_cycle_id = requested_cycle_id
    AND cycle.status = 'running'
    AND cycle.worker_id = requested_worker_id
    AND cycle.lease_generation = requested_cycle_generation
    AND cycle.lease_expires_at >= clock_timestamp()
    AND requested_lease_seconds BETWEEN 30 AND 3600
  RETURNING true;
$$;

CREATE OR REPLACE FUNCTION fail_agent_cycle(
  requested_cycle_id uuid,
  requested_cycle_generation bigint,
  requested_worker_id text,
  requested_error_code text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE acquisition_agent_cycles cycle
  SET status = 'failed', completed_at = clock_timestamp(),
      last_error_code = requested_error_code, updated_at = clock_timestamp()
  WHERE cycle.agent_cycle_id = requested_cycle_id
    AND cycle.status = 'running'
    AND cycle.worker_id = requested_worker_id
    AND cycle.lease_generation = requested_cycle_generation;
END;
$$;

CREATE OR REPLACE FUNCTION get_agent_cycle_result(requested_cycle_id uuid)
RETURNS TABLE (
  status text,
  properties_read integer,
  properties_succeeded integer,
  properties_partial integer,
  properties_failed integer,
  alert_candidates integer
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT cycle.status, cycle.properties_read, cycle.properties_succeeded,
    cycle.properties_partial, cycle.properties_failed, cycle.alert_candidates
  FROM acquisition_agent_cycles cycle
  WHERE cycle.agent_cycle_id = requested_cycle_id
    AND cycle.status IN ('succeeded', 'partial');
$$;

CREATE OR REPLACE FUNCTION finish_agent_cycle(
  requested_cycle_id uuid,
  requested_cycle_generation bigint,
  requested_worker_id text
)
RETURNS TABLE (
  status text,
  properties_read integer,
  properties_succeeded integer,
  properties_partial integer,
  properties_failed integer,
  alert_candidates integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  unfinished integer;
BEGIN
  SELECT count(*) INTO unfinished FROM acquisition_agent_property_work work
  WHERE work.agent_cycle_id = requested_cycle_id
    AND work.status IN ('pending', 'running', 'retryable');
  IF unfinished > 0 THEN RAISE EXCEPTION 'agent cycle still has unfinished work'; END IF;
  UPDATE acquisition_agent_cycles cycle
  SET properties_succeeded = summary.succeeded,
      properties_partial = summary.partial,
      properties_failed = summary.failed,
      alert_candidates = summary.alerts,
      status = CASE WHEN summary.partial > 0 OR summary.failed > 0 THEN 'partial' ELSE 'succeeded' END,
      completed_at = clock_timestamp(),
      updated_at = clock_timestamp()
  FROM (
    SELECT
      count(*) FILTER (WHERE work.status = 'succeeded')::integer AS succeeded,
      count(*) FILTER (WHERE work.status = 'partial')::integer AS partial,
      count(*) FILTER (WHERE work.status = 'failed')::integer AS failed,
      count(*) FILTER (WHERE work.alert_candidate)::integer AS alerts
    FROM acquisition_agent_property_work work
    WHERE work.agent_cycle_id = requested_cycle_id
  ) summary
  WHERE cycle.agent_cycle_id = requested_cycle_id
    AND cycle.status = 'running'
    AND cycle.worker_id = requested_worker_id
    AND cycle.lease_generation = requested_cycle_generation;
  IF NOT FOUND THEN RAISE EXCEPTION 'agent cycle lease was lost'; END IF;
  WITH ranked AS (
    SELECT work.agent_property_work_id,
      row_number() OVER (
        PARTITION BY work.tenant_id, work.score_profile_version_id
        ORDER BY work.opportunity_score DESC NULLS LAST, work.property_id
      )::integer AS rank_position
    FROM acquisition_agent_property_work work
    WHERE work.agent_cycle_id = requested_cycle_id
  )
  UPDATE acquisition_agent_property_work work
  SET rank_position = ranked.rank_position
  FROM ranked
  WHERE work.agent_property_work_id = ranked.agent_property_work_id;
  RETURN QUERY SELECT result.status, result.properties_read, result.properties_succeeded,
    result.properties_partial, result.properties_failed, result.alert_candidates
  FROM acquisition_agent_cycles result
  WHERE result.agent_cycle_id = requested_cycle_id;
END;
$$;

REVOKE ALL ON TABLE acquisition_agent_cycles, acquisition_agent_property_work,
  acquisition_agent_stage_runs, acquisition_agent_alert_outbox FROM PUBLIC;
REVOKE ALL ON FUNCTION start_agent_cycle(uuid, uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION claim_agent_property_work(uuid, text, bigint, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION renew_agent_property_work(uuid, bigint, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION record_agent_stage(uuid, bigint, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION complete_agent_property_work(uuid, bigint, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION resolve_agent_intelligence_stage(uuid, bigint, text, text, timestamptz)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION fail_agent_property_work(uuid, bigint, text, text, text, boolean)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION renew_agent_cycle(uuid, bigint, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION fail_agent_cycle(uuid, bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_agent_cycle_result(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION finish_agent_cycle(uuid, bigint, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION start_agent_cycle(uuid, uuid, text, integer) TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION claim_agent_property_work(uuid, text, bigint, integer, integer)
  TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION renew_agent_property_work(uuid, bigint, text, integer)
  TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION record_agent_stage(uuid, bigint, text, text, text, jsonb)
  TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION complete_agent_property_work(uuid, bigint, text, text, boolean)
  TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION resolve_agent_intelligence_stage(uuid, bigint, text, text, timestamptz)
  TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION fail_agent_property_work(uuid, bigint, text, text, text, boolean)
  TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION renew_agent_cycle(uuid, bigint, text, integer) TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION fail_agent_cycle(uuid, bigint, text, text) TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION get_agent_cycle_result(uuid) TO eagleeye_agent;
GRANT EXECUTE ON FUNCTION finish_agent_cycle(uuid, bigint, text) TO eagleeye_agent;
