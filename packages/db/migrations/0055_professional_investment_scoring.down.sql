REVOKE ALL ON FUNCTION persist_property_intelligence_score(
  uuid, uuid, uuid, numeric, numeric, text, jsonb, jsonb, jsonb,
  jsonb, jsonb, timestamptz, text
) FROM eagleeye_scoring_engine;
DROP FUNCTION activate_score_profile_version(uuid);
DROP FUNCTION register_score_profile_version(
  uuid, integer, jsonb, numeric, numeric, numeric, uuid
);
DROP FUNCTION persist_property_intelligence_score(
  uuid, uuid, uuid, numeric, numeric, text, jsonb, jsonb, jsonb,
  jsonb, jsonb, timestamptz, text
);
DROP TRIGGER IF EXISTS trg_score_profile_version_immutable ON score_profile_versions;
DROP FUNCTION IF EXISTS protect_score_profile_version_definition();

DROP INDEX idx_property_scores_tenant_decision_score;
DROP INDEX uq_property_scores_tenant_idempotency;
ALTER TABLE property_scores
  DROP CONSTRAINT ck_property_scores_idempotency_key,
  DROP COLUMN idempotency_key,
  DROP COLUMN market_trend_prediction_id,
  DROP COLUMN competition_prediction_id,
  DROP COLUMN factor_snapshot,
  DROP COLUMN category_scores,
  DROP COLUMN decision,
  DROP COLUMN confidence_score,
  DROP COLUMN score_profile_version_id;

DROP TABLE market_trend_predictions;
DROP TABLE competition_predictions;
DROP TABLE score_profile_versions;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_scoring_engine') THEN
    DROP ROLE eagleeye_scoring_engine;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_scoring_operator') THEN
    DROP ROLE eagleeye_scoring_operator;
  END IF;
END
$$;
