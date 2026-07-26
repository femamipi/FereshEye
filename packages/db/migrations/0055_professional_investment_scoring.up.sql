DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_scoring_engine') THEN
    CREATE ROLE eagleeye_scoring_engine
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_scoring_operator') THEN
    CREATE ROLE eagleeye_scoring_operator
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE score_profile_versions (
  score_profile_version_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  score_profile_id uuid NOT NULL REFERENCES score_profiles(score_profile_id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  version integer NOT NULL CHECK (version > 0),
  factor_catalog jsonb NOT NULL CHECK (
    jsonb_typeof(factor_catalog) = 'array' AND jsonb_array_length(factor_catalog) >= 100
  ),
  review_threshold numeric(6,3) NOT NULL CHECK (review_threshold BETWEEN 0 AND 100),
  decline_threshold numeric(6,3) NOT NULL CHECK (
    decline_threshold BETWEEN 0 AND 100 AND decline_threshold < review_threshold
  ),
  minimum_confidence numeric(5,4) NOT NULL CHECK (minimum_confidence BETWEEN 0 AND 1),
  definition_sha256 char(64) NOT NULL CHECK (definition_sha256 ~ '^[a-f0-9]{64}$'),
  activated_at timestamptz,
  retired_at timestamptz CHECK (
    retired_at IS NULL OR (activated_at IS NOT NULL AND retired_at >= activated_at)
  ),
  created_by_user_id uuid NOT NULL REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (score_profile_id, version),
  UNIQUE (score_profile_id, definition_sha256)
);

CREATE UNIQUE INDEX uq_score_profile_versions_active
  ON score_profile_versions(score_profile_id)
  WHERE activated_at IS NOT NULL AND retired_at IS NULL;

CREATE TABLE competition_predictions (
  competition_prediction_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  model_version_id uuid REFERENCES ml_model_versions(model_version_id),
  score numeric(6,3) NOT NULL CHECK (score BETWEEN 0 AND 100),
  confidence_score numeric(5,4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  level text NOT NULL CHECK (level IN ('low', 'moderate', 'high', 'extreme')),
  components jsonb NOT NULL CHECK (jsonb_typeof(components) = 'object'),
  evidence_as_of timestamptz NOT NULL,
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$'),
  predicted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE TABLE market_trend_predictions (
  market_trend_prediction_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  model_version_id uuid REFERENCES ml_model_versions(model_version_id),
  score numeric(6,3) NOT NULL CHECK (score BETWEEN 0 AND 100),
  confidence_score numeric(5,4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  direction text NOT NULL CHECK (direction IN ('declining', 'stable', 'rising')),
  annual_price_growth numeric(12,8) NOT NULL,
  annual_rent_growth numeric(12,8) NOT NULL,
  price_momentum numeric(8,6) NOT NULL CHECK (price_momentum BETWEEN -1 AND 1),
  volatility numeric(12,8) NOT NULL CHECK (volatility >= 0),
  liquidity_trend numeric(8,6) NOT NULL CHECK (liquidity_trend BETWEEN -1 AND 1),
  evidence_as_of timestamptz NOT NULL,
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$'),
  predicted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key)
);

ALTER TABLE property_scores
  ADD COLUMN score_profile_version_id uuid REFERENCES score_profile_versions(score_profile_version_id),
  ADD COLUMN confidence_score numeric(5,4)
    CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  ADD COLUMN decision text CHECK (decision IS NULL OR decision IN ('pursue', 'review', 'decline')),
  ADD COLUMN category_scores jsonb CHECK (
    category_scores IS NULL OR jsonb_typeof(category_scores) = 'object'
  ),
  ADD COLUMN factor_snapshot jsonb CHECK (
    factor_snapshot IS NULL OR jsonb_typeof(factor_snapshot) = 'array'
  ),
  ADD COLUMN competition_prediction_id uuid
    REFERENCES competition_predictions(competition_prediction_id),
  ADD COLUMN market_trend_prediction_id uuid
    REFERENCES market_trend_predictions(market_trend_prediction_id),
  ADD COLUMN idempotency_key text,
  ADD CONSTRAINT ck_property_scores_idempotency_key
    CHECK (idempotency_key IS NULL OR idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$');

CREATE UNIQUE INDEX uq_property_scores_tenant_idempotency
  ON property_scores(tenant_id, idempotency_key)
  WHERE tenant_id IS NOT NULL AND idempotency_key IS NOT NULL;
CREATE INDEX idx_competition_predictions_property_date
  ON competition_predictions(property_id, predicted_at DESC);
CREATE INDEX idx_market_trend_predictions_property_date
  ON market_trend_predictions(property_id, predicted_at DESC);
CREATE INDEX idx_property_scores_tenant_decision_score
  ON property_scores(tenant_id, decision, unified_score DESC, scored_at DESC);

ALTER TABLE score_profile_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE score_profile_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE competition_predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE competition_predictions FORCE ROW LEVEL SECURITY;
ALTER TABLE market_trend_predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_trend_predictions FORCE ROW LEVEL SECURITY;

CREATE POLICY score_profile_versions_tenant ON score_profile_versions
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY competition_predictions_tenant ON competition_predictions
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY market_trend_predictions_tenant ON market_trend_predictions
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE OR REPLACE FUNCTION protect_score_profile_version_definition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.score_profile_id IS DISTINCT FROM NEW.score_profile_id
     OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
     OR OLD.version IS DISTINCT FROM NEW.version
     OR OLD.factor_catalog IS DISTINCT FROM NEW.factor_catalog
     OR OLD.review_threshold IS DISTINCT FROM NEW.review_threshold
     OR OLD.decline_threshold IS DISTINCT FROM NEW.decline_threshold
     OR OLD.minimum_confidence IS DISTINCT FROM NEW.minimum_confidence
     OR OLD.definition_sha256 IS DISTINCT FROM NEW.definition_sha256
     OR OLD.created_by_user_id IS DISTINCT FROM NEW.created_by_user_id
     OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'score profile version definitions are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_score_profile_version_immutable
BEFORE UPDATE ON score_profile_versions
FOR EACH ROW EXECUTE FUNCTION protect_score_profile_version_definition();

CREATE OR REPLACE FUNCTION register_score_profile_version(
  requested_score_profile_id uuid,
  requested_version integer,
  requested_factor_catalog jsonb,
  requested_review_threshold numeric,
  requested_decline_threshold numeric,
  requested_minimum_confidence numeric,
  requested_created_by_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_tenant_id uuid := app_current_tenant_id();
  selected_version_id uuid;
  selected_definition_sha256 text;
  factor_count integer;
  distinct_factor_count integer;
BEGIN
  IF selected_tenant_id IS NULL
     OR requested_version <= 0
     OR jsonb_typeof(requested_factor_catalog) <> 'array'
     OR jsonb_array_length(requested_factor_catalog) < 100
     OR requested_review_threshold NOT BETWEEN 0 AND 100
     OR requested_decline_threshold NOT BETWEEN 0 AND 100
     OR requested_decline_threshold >= requested_review_threshold
     OR requested_minimum_confidence NOT BETWEEN 0 AND 1 THEN
    RAISE EXCEPTION 'invalid score profile version';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM score_profiles profile
    WHERE profile.score_profile_id = requested_score_profile_id
      AND profile.tenant_id = selected_tenant_id
  ) OR NOT EXISTS (
    SELECT 1 FROM users
    WHERE user_id = requested_created_by_user_id
      AND tenant_id = selected_tenant_id
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'score profile or active author not found for tenant';
  END IF;
  SELECT count(*), count(DISTINCT factor->>'id')
  INTO factor_count, distinct_factor_count
  FROM jsonb_array_elements(requested_factor_catalog) factor
  WHERE factor->>'id' ~ '^[a-z][a-z0-9_]{1,99}$'
    AND (factor->>'weight')::numeric > 0
    AND (factor->>'missingValue')::numeric BETWEEN 0 AND 1
    AND (factor->>'upperBound')::numeric > (factor->>'lowerBound')::numeric
    AND factor->>'normalization' IN (
      'min_max', 'inverse_min_max', 'logistic', 'inverse_logistic', 'binary'
    );
  IF factor_count <> jsonb_array_length(requested_factor_catalog)
     OR distinct_factor_count <> factor_count THEN
    RAISE EXCEPTION 'invalid or duplicate scoring factor definition';
  END IF;
  selected_definition_sha256 := encode(
    digest(convert_to(requested_factor_catalog::text, 'UTF8'), 'sha256'), 'hex'
  );
  INSERT INTO score_profile_versions (
    score_profile_id, tenant_id, version, factor_catalog, review_threshold,
    decline_threshold, minimum_confidence, definition_sha256, created_by_user_id
  )
  VALUES (
    requested_score_profile_id, selected_tenant_id, requested_version,
    requested_factor_catalog, requested_review_threshold, requested_decline_threshold,
    requested_minimum_confidence, selected_definition_sha256, requested_created_by_user_id
  )
  RETURNING score_profile_version_id INTO selected_version_id;
  RETURN selected_version_id;
END;
$$;

CREATE OR REPLACE FUNCTION activate_score_profile_version(
  requested_score_profile_version_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_tenant_id uuid := app_current_tenant_id();
  selected_profile_id uuid;
BEGIN
  SELECT score_profile_id INTO selected_profile_id
  FROM score_profile_versions
  WHERE score_profile_version_id = requested_score_profile_version_id
    AND tenant_id = selected_tenant_id
    AND activated_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft score profile version not found for tenant'; END IF;
  UPDATE score_profile_versions
  SET retired_at = now()
  WHERE score_profile_id = selected_profile_id
    AND activated_at IS NOT NULL
    AND retired_at IS NULL;
  UPDATE score_profile_versions
  SET activated_at = now()
  WHERE score_profile_version_id = requested_score_profile_version_id;
END;
$$;

CREATE OR REPLACE FUNCTION persist_property_intelligence_score(
  requested_property_id uuid,
  requested_model_version_id uuid,
  requested_score_profile_version_id uuid,
  requested_score numeric,
  requested_confidence numeric,
  requested_decision text,
  requested_category_scores jsonb,
  requested_factor_snapshot jsonb,
  requested_explanation jsonb,
  requested_competition jsonb,
  requested_market_trend jsonb,
  requested_evidence_as_of timestamptz,
  requested_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_tenant_id uuid := app_current_tenant_id();
  selected_score_profile_id uuid;
  selected_competition_id uuid;
  selected_market_trend_id uuid;
  selected_score_id uuid;
  existing property_scores%ROWTYPE;
BEGIN
  IF selected_tenant_id IS NULL
     OR requested_score NOT BETWEEN 0 AND 100
     OR requested_confidence NOT BETWEEN 0 AND 1
     OR requested_decision NOT IN ('pursue', 'review', 'decline')
     OR jsonb_typeof(requested_category_scores) <> 'object'
     OR jsonb_typeof(requested_factor_snapshot) <> 'array'
     OR jsonb_array_length(requested_factor_snapshot) < 100
     OR jsonb_typeof(requested_explanation) <> 'object'
     OR jsonb_typeof(requested_competition) <> 'object'
     OR jsonb_typeof(requested_market_trend) <> 'object'
     OR requested_evidence_as_of > now()
     OR requested_idempotency_key !~ '^[A-Za-z0-9:_-]{1,180}$' THEN
    RAISE EXCEPTION 'invalid property intelligence score';
  END IF;
  SELECT version.score_profile_id INTO selected_score_profile_id
  FROM score_profile_versions version
  WHERE version.score_profile_version_id = requested_score_profile_version_id
    AND version.tenant_id = selected_tenant_id
    AND version.activated_at IS NOT NULL
    AND version.retired_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'active score profile version not found for tenant'; END IF;
  IF NOT EXISTS (SELECT 1 FROM properties WHERE property_id = requested_property_id) THEN
    RAISE EXCEPTION 'property not found';
  END IF;

  INSERT INTO competition_predictions (
    tenant_id, property_id, model_version_id, score, confidence_score, level,
    components, evidence_as_of, idempotency_key
  )
  VALUES (
    selected_tenant_id, requested_property_id, requested_model_version_id,
    (requested_competition->>'score')::numeric,
    (requested_competition->>'confidence')::numeric,
    requested_competition->>'level', requested_competition->'components',
    requested_evidence_as_of, requested_idempotency_key || ':competition'
  )
  ON CONFLICT (tenant_id, idempotency_key) DO UPDATE SET
    idempotency_key = competition_predictions.idempotency_key
  RETURNING competition_prediction_id INTO selected_competition_id;
  IF NOT EXISTS (
    SELECT 1 FROM competition_predictions prediction
    WHERE prediction.competition_prediction_id = selected_competition_id
      AND prediction.property_id = requested_property_id
      AND prediction.model_version_id IS NOT DISTINCT FROM requested_model_version_id
      AND prediction.score = (requested_competition->>'score')::numeric
      AND prediction.confidence_score = (requested_competition->>'confidence')::numeric
      AND prediction.level = requested_competition->>'level'
      AND prediction.components = requested_competition->'components'
      AND prediction.evidence_as_of = requested_evidence_as_of
  ) THEN
    RAISE EXCEPTION 'competition idempotency key was reused with different inputs';
  END IF;

  INSERT INTO market_trend_predictions (
    tenant_id, property_id, model_version_id, score, confidence_score, direction,
    annual_price_growth, annual_rent_growth, price_momentum, volatility,
    liquidity_trend, evidence_as_of, idempotency_key
  )
  VALUES (
    selected_tenant_id, requested_property_id, requested_model_version_id,
    (requested_market_trend->>'score')::numeric,
    (requested_market_trend->>'confidence')::numeric,
    requested_market_trend->>'direction',
    (requested_market_trend->>'annualPriceGrowth')::numeric,
    (requested_market_trend->>'annualRentGrowth')::numeric,
    (requested_market_trend->>'priceMomentum')::numeric,
    (requested_market_trend->>'volatility')::numeric,
    (requested_market_trend->>'liquidityTrend')::numeric,
    requested_evidence_as_of, requested_idempotency_key || ':trend'
  )
  ON CONFLICT (tenant_id, idempotency_key) DO UPDATE SET
    idempotency_key = market_trend_predictions.idempotency_key
  RETURNING market_trend_prediction_id INTO selected_market_trend_id;
  IF NOT EXISTS (
    SELECT 1 FROM market_trend_predictions prediction
    WHERE prediction.market_trend_prediction_id = selected_market_trend_id
      AND prediction.property_id = requested_property_id
      AND prediction.model_version_id IS NOT DISTINCT FROM requested_model_version_id
      AND prediction.score = (requested_market_trend->>'score')::numeric
      AND prediction.confidence_score = (requested_market_trend->>'confidence')::numeric
      AND prediction.direction = requested_market_trend->>'direction'
      AND prediction.annual_price_growth =
        (requested_market_trend->>'annualPriceGrowth')::numeric
      AND prediction.annual_rent_growth =
        (requested_market_trend->>'annualRentGrowth')::numeric
      AND prediction.price_momentum = (requested_market_trend->>'priceMomentum')::numeric
      AND prediction.volatility = (requested_market_trend->>'volatility')::numeric
      AND prediction.liquidity_trend = (requested_market_trend->>'liquidityTrend')::numeric
      AND prediction.evidence_as_of = requested_evidence_as_of
  ) THEN
    RAISE EXCEPTION 'market trend idempotency key was reused with different inputs';
  END IF;

  INSERT INTO property_scores (
    property_id, tenant_id, model_version_id, score_profile_id,
    score_profile_version_id, unified_score, data_confidence_score,
    confidence_score, decision, category_scores, factor_snapshot, explanation,
    competition_prediction_id, market_trend_prediction_id, idempotency_key
  )
  VALUES (
    requested_property_id, selected_tenant_id, requested_model_version_id,
    selected_score_profile_id, requested_score_profile_version_id,
    requested_score, requested_confidence * 100, requested_confidence,
    requested_decision, requested_category_scores, requested_factor_snapshot,
    requested_explanation, selected_competition_id, selected_market_trend_id,
    requested_idempotency_key
  )
  ON CONFLICT (tenant_id, idempotency_key)
    WHERE tenant_id IS NOT NULL AND idempotency_key IS NOT NULL
  DO NOTHING
  RETURNING property_score_id INTO selected_score_id;

  IF selected_score_id IS NULL THEN
    SELECT * INTO existing FROM property_scores
    WHERE tenant_id = selected_tenant_id AND idempotency_key = requested_idempotency_key;
    IF existing.property_id IS DISTINCT FROM requested_property_id
       OR existing.score_profile_version_id IS DISTINCT FROM requested_score_profile_version_id
       OR existing.unified_score IS DISTINCT FROM requested_score::numeric(6,3)
       OR existing.factor_snapshot IS DISTINCT FROM requested_factor_snapshot THEN
      RAISE EXCEPTION 'score idempotency key was reused with different inputs';
    END IF;
    RETURN existing.property_score_id;
  END IF;
  RETURN selected_score_id;
END;
$$;

REVOKE ALL ON TABLE score_profile_versions, competition_predictions,
  market_trend_predictions FROM PUBLIC;
REVOKE ALL ON FUNCTION register_score_profile_version(
  uuid, integer, jsonb, numeric, numeric, numeric, uuid
) FROM PUBLIC;
REVOKE ALL ON FUNCTION activate_score_profile_version(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION persist_property_intelligence_score(
  uuid, uuid, uuid, numeric, numeric, text, jsonb, jsonb, jsonb,
  jsonb, jsonb, timestamptz, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION register_score_profile_version(
  uuid, integer, jsonb, numeric, numeric, numeric, uuid
) TO eagleeye_scoring_operator;
GRANT EXECUTE ON FUNCTION activate_score_profile_version(uuid)
  TO eagleeye_scoring_operator;
GRANT EXECUTE ON FUNCTION persist_property_intelligence_score(
  uuid, uuid, uuid, numeric, numeric, text, jsonb, jsonb, jsonb,
  jsonb, jsonb, timestamptz, text
) TO eagleeye_scoring_engine;
GRANT SELECT ON score_profile_versions TO eagleeye_scoring_engine;
GRANT SELECT ON score_profile_versions, competition_predictions,
  market_trend_predictions TO eagleeye_scoring_operator;
