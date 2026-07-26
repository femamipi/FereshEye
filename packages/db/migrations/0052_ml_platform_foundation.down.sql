DROP FUNCTION IF EXISTS fail_ml_prediction_request(uuid, bigint, text, text);
DROP FUNCTION IF EXISTS complete_ml_prediction_request(uuid, bigint, text, numeric, numeric, numeric, numeric, jsonb);
DROP FUNCTION IF EXISTS claim_ml_prediction_requests(text, integer, integer);
DROP FUNCTION IF EXISTS enqueue_ml_prediction_request(uuid, text, uuid, text, uuid);
DROP FUNCTION IF EXISTS activate_ml_model_deployment(uuid, text, text, uuid, uuid);
DROP FUNCTION IF EXISTS record_ml_model_evaluation(uuid, text, text, text, jsonb, jsonb, boolean, timestamptz);
DROP FUNCTION IF EXISTS register_ml_model_artifact(text, text, text, text, text, uuid, text, text, integer, text, text, jsonb);
DROP FUNCTION IF EXISTS persist_ml_feature_snapshot(uuid, uuid, jsonb, text, timestamptz);
DROP FUNCTION IF EXISTS activate_ml_feature_set(uuid);
DROP FUNCTION IF EXISTS register_ml_feature_set(text, text, jsonb, text, uuid);

DROP TABLE IF EXISTS ml_model_monitoring_metrics;
DROP TABLE IF EXISTS ml_prediction_feedback;
DROP TABLE IF EXISTS ml_prediction_requests;
DROP TABLE IF EXISTS ml_model_deployments;
DROP TABLE IF EXISTS ml_model_evaluations;
DROP TABLE IF EXISTS ml_training_runs;

ALTER TABLE ml_model_versions
  DROP CONSTRAINT IF EXISTS ck_ml_model_versions_safe_linear_features,
  DROP CONSTRAINT IF EXISTS ck_ml_model_versions_artifact_metadata,
  DROP CONSTRAINT IF EXISTS ck_ml_model_versions_artifact_size,
  DROP CONSTRAINT IF EXISTS ck_ml_model_versions_artifact_sha256,
  DROP CONSTRAINT IF EXISTS ck_ml_model_versions_runtime_kind,
  DROP COLUMN IF EXISTS training_code_version,
  DROP COLUMN IF EXISTS artifact_size_bytes,
  DROP COLUMN IF EXISTS artifact_sha256,
  DROP COLUMN IF EXISTS runtime_kind,
  DROP COLUMN IF EXISTS feature_set_id;

DROP INDEX IF EXISTS idx_ml_feature_snapshots_property_set_observed;
DROP INDEX IF EXISTS uq_ml_feature_snapshots_identity;
ALTER TABLE ml_feature_snapshots
  DROP COLUMN IF EXISTS observed_at,
  DROP COLUMN IF EXISTS feature_set_id;

DROP TABLE IF EXISTS ml_feature_sets;
DROP ROLE IF EXISTS eagleeye_ml_operator;
DROP ROLE IF EXISTS eagleeye_ml_inference;
DROP ROLE IF EXISTS eagleeye_ml_requester;
