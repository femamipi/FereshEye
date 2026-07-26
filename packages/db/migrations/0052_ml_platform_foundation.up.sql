DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_ml_requester') THEN
    CREATE ROLE eagleeye_ml_requester
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_ml_inference') THEN
    CREATE ROLE eagleeye_ml_inference
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_ml_operator') THEN
    CREATE ROLE eagleeye_ml_operator
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE ml_feature_sets (
  feature_set_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feature_set_name text NOT NULL CHECK (feature_set_name ~ '^[a-z][a-z0-9_]{0,99}$'),
  feature_set_version text NOT NULL CHECK (feature_set_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  entity_type text NOT NULL DEFAULT 'property' CHECK (entity_type = 'property'),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  manifest jsonb NOT NULL CHECK (jsonb_typeof(manifest) = 'object'),
  manifest_sha256 char(64) NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'retired')),
  created_by_user_id uuid REFERENCES users(user_id),
  activated_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (feature_set_name, feature_set_version),
  CHECK (
    (status = 'draft' AND activated_at IS NULL AND retired_at IS NULL)
    OR (status = 'active' AND activated_at IS NOT NULL AND retired_at IS NULL)
    OR (status = 'retired' AND activated_at IS NOT NULL AND retired_at IS NOT NULL)
  )
);

ALTER TABLE ml_feature_snapshots
  ADD COLUMN feature_set_id uuid REFERENCES ml_feature_sets(feature_set_id),
  ADD COLUMN observed_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX uq_ml_feature_snapshots_identity
  ON ml_feature_snapshots(property_id, feature_set_name, feature_set_version, feature_hash);
CREATE INDEX idx_ml_feature_snapshots_property_set_observed
  ON ml_feature_snapshots(property_id, feature_set_name, feature_set_version, observed_at DESC);

ALTER TABLE ml_model_versions
  ADD COLUMN feature_set_id uuid REFERENCES ml_feature_sets(feature_set_id),
  ADD COLUMN runtime_kind text,
  ADD COLUMN artifact_sha256 char(64),
  ADD COLUMN artifact_size_bytes integer,
  ADD COLUMN training_code_version text,
  ADD CONSTRAINT ck_ml_model_versions_runtime_kind
    CHECK (runtime_kind IS NULL OR runtime_kind IN ('safe_linear_v1', 'external_service_v1')),
  ADD CONSTRAINT ck_ml_model_versions_artifact_sha256
    CHECK (artifact_sha256 IS NULL OR artifact_sha256 ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ck_ml_model_versions_artifact_size
    CHECK (artifact_size_bytes IS NULL OR artifact_size_bytes BETWEEN 1 AND 5000000),
  ADD CONSTRAINT ck_ml_model_versions_artifact_metadata
    CHECK (
      (runtime_kind IS NULL AND artifact_sha256 IS NULL AND artifact_size_bytes IS NULL)
      OR (
        runtime_kind IS NOT NULL
        AND artifact_uri IS NOT NULL
        AND artifact_sha256 IS NOT NULL
        AND artifact_size_bytes IS NOT NULL
      )
    ),
  ADD CONSTRAINT ck_ml_model_versions_safe_linear_features
    CHECK (runtime_kind IS DISTINCT FROM 'safe_linear_v1' OR feature_set_id IS NOT NULL);

CREATE TABLE ml_training_runs (
  training_run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id uuid NOT NULL REFERENCES ml_models(model_id),
  feature_set_id uuid NOT NULL REFERENCES ml_feature_sets(feature_set_id),
  training_dataset_uri text NOT NULL CHECK (length(training_dataset_uri) BETWEEN 1 AND 2000),
  dataset_sha256 char(64) NOT NULL CHECK (dataset_sha256 ~ '^[a-f0-9]{64}$'),
  code_version text NOT NULL CHECK (length(code_version) BETWEEN 1 AND 200),
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(parameters) = 'object'),
  status text NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  metrics jsonb CHECK (metrics IS NULL OR jsonb_typeof(metrics) = 'object'),
  started_at timestamptz,
  completed_at timestamptz,
  created_by_user_id uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'queued' AND started_at IS NULL AND completed_at IS NULL)
    OR (status = 'running' AND started_at IS NOT NULL AND completed_at IS NULL)
    OR (status IN ('succeeded', 'failed', 'cancelled') AND completed_at IS NOT NULL)
  )
);

CREATE INDEX idx_ml_training_runs_model_created
  ON ml_training_runs(model_id, created_at DESC);

CREATE TABLE ml_model_evaluations (
  model_evaluation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_version_id uuid NOT NULL REFERENCES ml_model_versions(model_version_id) ON DELETE CASCADE,
  evaluation_name text NOT NULL CHECK (length(evaluation_name) BETWEEN 1 AND 200),
  dataset_uri text NOT NULL CHECK (length(dataset_uri) BETWEEN 1 AND 2000),
  dataset_sha256 char(64) NOT NULL CHECK (dataset_sha256 ~ '^[a-f0-9]{64}$'),
  metrics jsonb NOT NULL CHECK (jsonb_typeof(metrics) = 'object'),
  thresholds jsonb NOT NULL CHECK (jsonb_typeof(thresholds) = 'object'),
  passed boolean NOT NULL,
  evaluated_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (model_version_id, evaluation_name, dataset_sha256)
);

CREATE TABLE ml_model_deployments (
  model_deployment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prediction_type text NOT NULL CHECK (prediction_type ~ '^[a-z][a-z0-9_]{0,99}$'),
  environment text NOT NULL CHECK (environment IN ('staging', 'production', 'shadow')),
  model_version_id uuid NOT NULL REFERENCES ml_model_versions(model_version_id),
  feature_set_id uuid REFERENCES ml_feature_sets(feature_set_id),
  generation bigint NOT NULL DEFAULT 1 CHECK (generation > 0),
  status text NOT NULL CHECK (status IN ('active', 'inactive')),
  deployed_by_user_id uuid REFERENCES users(user_id),
  deployed_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK (
    (status = 'active' AND ended_at IS NULL)
    OR (status = 'inactive' AND ended_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX uq_ml_model_deployments_active_target
  ON ml_model_deployments(prediction_type, environment)
  WHERE status = 'active';
CREATE INDEX idx_ml_model_deployments_version
  ON ml_model_deployments(model_version_id, deployed_at DESC);

CREATE TABLE ml_prediction_requests (
  prediction_request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  prediction_type text NOT NULL CHECK (prediction_type ~ '^[a-z][a-z0-9_]{0,99}$'),
  model_version_id uuid NOT NULL REFERENCES ml_model_versions(model_version_id),
  feature_snapshot_id uuid NOT NULL REFERENCES ml_feature_snapshots(feature_snapshot_id),
  idempotency_key text NOT NULL UNIQUE CHECK (idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'dead')),
  generation bigint NOT NULL DEFAULT 1 CHECK (generation > 0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz,
  claimed_by text,
  last_error_code text,
  prediction_id uuid REFERENCES ml_predictions(prediction_id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'processing' AND lease_expires_at IS NOT NULL AND claimed_by IS NOT NULL)
    OR (status <> 'processing' AND lease_expires_at IS NULL AND claimed_by IS NULL)
  ),
  CHECK (
    (status = 'completed' AND prediction_id IS NOT NULL AND completed_at IS NOT NULL)
    OR (status <> 'completed' AND prediction_id IS NULL AND completed_at IS NULL)
  )
);

CREATE INDEX idx_ml_prediction_requests_claim
  ON ml_prediction_requests(status, available_at, prediction_request_id)
  WHERE status IN ('pending', 'processing');
CREATE INDEX idx_ml_prediction_requests_property_type
  ON ml_prediction_requests(property_id, prediction_type, requested_at DESC);

CREATE TABLE ml_prediction_feedback (
  prediction_feedback_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  prediction_id uuid NOT NULL REFERENCES ml_predictions(prediction_id) ON DELETE CASCADE,
  feedback_type text NOT NULL CHECK (feedback_type IN ('actual_outcome', 'review_correction', 'quality_flag')),
  actual_value_numeric numeric(18,6),
  actual_value_json jsonb,
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  observed_at timestamptz NOT NULL,
  submitted_by_user_id uuid NOT NULL REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((actual_value_numeric IS NOT NULL)::integer + (actual_value_json IS NOT NULL)::integer <= 1)
);

ALTER TABLE ml_prediction_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE ml_prediction_feedback FORCE ROW LEVEL SECURITY;
CREATE POLICY ml_prediction_feedback_tenant_isolation ON ml_prediction_feedback
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE INDEX idx_ml_prediction_feedback_tenant_observed
  ON ml_prediction_feedback(tenant_id, observed_at DESC);

CREATE TABLE ml_model_monitoring_metrics (
  model_monitoring_metric_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_version_id uuid NOT NULL REFERENCES ml_model_versions(model_version_id) ON DELETE CASCADE,
  metric_name text NOT NULL CHECK (metric_name ~ '^[a-z][a-z0-9_.]{0,99}$'),
  segment_key text NOT NULL DEFAULT 'global' CHECK (length(segment_key) BETWEEN 1 AND 200),
  window_start timestamptz NOT NULL,
  window_end timestamptz NOT NULL,
  metric_value numeric(18,8) NOT NULL,
  sample_count bigint NOT NULL CHECK (sample_count >= 0),
  threshold_value numeric(18,8),
  threshold_breached boolean NOT NULL DEFAULT false,
  computed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (window_end > window_start),
  UNIQUE (model_version_id, metric_name, segment_key, window_start, window_end)
);

CREATE INDEX idx_ml_model_monitoring_breaches
  ON ml_model_monitoring_metrics(model_version_id, computed_at DESC)
  WHERE threshold_breached;

CREATE OR REPLACE FUNCTION register_ml_model_artifact(
  requested_model_name text,
  requested_model_family text,
  requested_prediction_target text,
  requested_owner_team text,
  requested_version_label text,
  requested_feature_set_id uuid,
  requested_artifact_uri text,
  requested_artifact_sha256 text,
  requested_artifact_size_bytes integer,
  requested_runtime_kind text,
  requested_training_code_version text,
  requested_metrics jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_model_id uuid;
  selected_model_version_id uuid;
  existing_hash text;
BEGIN
  IF requested_model_name !~ '^[a-z][a-z0-9_.-]{0,199}$'
     OR requested_prediction_target !~ '^[a-z][a-z0-9_]{0,99}$'
     OR length(requested_model_family) NOT BETWEEN 1 AND 200
     OR requested_version_label !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'
     OR length(requested_artifact_uri) NOT BETWEEN 1 AND 2000
     OR requested_artifact_sha256 !~ '^[a-f0-9]{64}$'
     OR requested_artifact_size_bytes NOT BETWEEN 1 AND 5000000
     OR requested_runtime_kind <> 'safe_linear_v1'
     OR length(requested_training_code_version) NOT BETWEEN 1 AND 200
     OR jsonb_typeof(requested_metrics) <> 'object' THEN
    RAISE EXCEPTION 'invalid model artifact registration';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM ml_feature_sets
    WHERE feature_set_id = requested_feature_set_id
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'active feature set is required for model registration';
  END IF;

  INSERT INTO ml_models (model_name, model_family, prediction_target, owner_team)
  VALUES (
    requested_model_name,
    requested_model_family,
    requested_prediction_target,
    requested_owner_team
  )
  ON CONFLICT (model_name) DO NOTHING
  RETURNING model_id INTO selected_model_id;

  IF selected_model_id IS NULL THEN
    SELECT model_id INTO selected_model_id
    FROM ml_models
    WHERE model_name = requested_model_name
      AND model_family = requested_model_family
      AND prediction_target = requested_prediction_target;
    IF selected_model_id IS NULL THEN
      RAISE EXCEPTION 'model identity is immutable';
    END IF;
  END IF;

  INSERT INTO ml_model_versions (
    model_id,
    version_label,
    artifact_uri,
    feature_schema,
    metrics,
    status,
    feature_set_id,
    runtime_kind,
    artifact_sha256,
    artifact_size_bytes,
    training_code_version
  )
  SELECT
    selected_model_id,
    requested_version_label,
    requested_artifact_uri,
    feature_set.manifest,
    requested_metrics,
    'staging',
    requested_feature_set_id,
    requested_runtime_kind,
    requested_artifact_sha256,
    requested_artifact_size_bytes,
    requested_training_code_version
  FROM ml_feature_sets feature_set
  WHERE feature_set.feature_set_id = requested_feature_set_id
  ON CONFLICT (model_id, version_label) DO NOTHING
  RETURNING model_version_id INTO selected_model_version_id;

  IF selected_model_version_id IS NULL THEN
    SELECT model_version_id, artifact_sha256::text
    INTO selected_model_version_id, existing_hash
    FROM ml_model_versions
    WHERE model_id = selected_model_id
      AND version_label = requested_version_label;
    IF existing_hash <> requested_artifact_sha256 THEN
      RAISE EXCEPTION 'model version is immutable';
    END IF;
  END IF;
  RETURN selected_model_version_id;
END;
$$;

CREATE OR REPLACE FUNCTION record_ml_model_evaluation(
  requested_model_version_id uuid,
  requested_evaluation_name text,
  requested_dataset_uri text,
  requested_dataset_sha256 text,
  requested_metrics jsonb,
  requested_thresholds jsonb,
  requested_passed boolean,
  requested_evaluated_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_evaluation_id uuid;
  existing_evaluation ml_model_evaluations%ROWTYPE;
BEGIN
  IF length(requested_evaluation_name) NOT BETWEEN 1 AND 200
     OR length(requested_dataset_uri) NOT BETWEEN 1 AND 2000
     OR requested_dataset_sha256 !~ '^[a-f0-9]{64}$'
     OR jsonb_typeof(requested_metrics) <> 'object'
     OR jsonb_typeof(requested_thresholds) <> 'object'
     OR requested_passed IS NULL
     OR requested_evaluated_at IS NULL
     OR requested_evaluated_at > clock_timestamp() + interval '5 minutes' THEN
    RAISE EXCEPTION 'invalid model evaluation';
  END IF;

  INSERT INTO ml_model_evaluations (
    model_version_id,
    evaluation_name,
    dataset_uri,
    dataset_sha256,
    metrics,
    thresholds,
    passed,
    evaluated_at
  )
  VALUES (
    requested_model_version_id,
    requested_evaluation_name,
    requested_dataset_uri,
    requested_dataset_sha256,
    requested_metrics,
    requested_thresholds,
    requested_passed,
    requested_evaluated_at
  )
  ON CONFLICT (model_version_id, evaluation_name, dataset_sha256) DO NOTHING
  RETURNING model_evaluation_id INTO selected_evaluation_id;

  IF selected_evaluation_id IS NULL THEN
    SELECT * INTO existing_evaluation
    FROM ml_model_evaluations
    WHERE model_version_id = requested_model_version_id
      AND evaluation_name = requested_evaluation_name
      AND dataset_sha256 = requested_dataset_sha256;
    IF existing_evaluation.metrics IS DISTINCT FROM requested_metrics
       OR existing_evaluation.thresholds IS DISTINCT FROM requested_thresholds
       OR existing_evaluation.passed IS DISTINCT FROM requested_passed
       OR existing_evaluation.dataset_uri IS DISTINCT FROM requested_dataset_uri
       OR existing_evaluation.evaluated_at IS DISTINCT FROM requested_evaluated_at THEN
      RAISE EXCEPTION 'model evaluation evidence is immutable';
    END IF;
    selected_evaluation_id := existing_evaluation.model_evaluation_id;
  END IF;
  RETURN selected_evaluation_id;
END;
$$;

CREATE OR REPLACE FUNCTION register_ml_feature_set(
  requested_name text,
  requested_version text,
  requested_manifest jsonb,
  requested_manifest_sha256 text,
  requested_actor_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_feature_set_id uuid;
  existing_hash text;
BEGIN
  IF requested_name !~ '^[a-z][a-z0-9_]{0,99}$'
     OR requested_version !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'
     OR jsonb_typeof(requested_manifest) <> 'object'
     OR requested_manifest->>'name' IS DISTINCT FROM requested_name
     OR requested_manifest->>'version' IS DISTINCT FROM requested_version
     OR requested_manifest->>'schemaVersion' IS DISTINCT FROM '1'
     OR requested_manifest->>'entityType' IS DISTINCT FROM 'property'
     OR (CASE
       WHEN jsonb_typeof(requested_manifest->'features') = 'array'
         THEN jsonb_array_length(requested_manifest->'features') NOT BETWEEN 1 AND 500
       ELSE true
     END)
     OR requested_manifest_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'invalid feature set registration';
  END IF;

  INSERT INTO ml_feature_sets (
    feature_set_name,
    feature_set_version,
    manifest,
    manifest_sha256,
    created_by_user_id
  )
  VALUES (
    requested_name,
    requested_version,
    requested_manifest,
    requested_manifest_sha256,
    requested_actor_id
  )
  ON CONFLICT (feature_set_name, feature_set_version) DO NOTHING
  RETURNING feature_set_id INTO selected_feature_set_id;

  IF selected_feature_set_id IS NULL THEN
    SELECT feature_set_id, manifest_sha256::text
    INTO selected_feature_set_id, existing_hash
    FROM ml_feature_sets
    WHERE feature_set_name = requested_name
      AND feature_set_version = requested_version;
    IF existing_hash <> requested_manifest_sha256 THEN
      RAISE EXCEPTION 'feature set version is immutable';
    END IF;
  END IF;
  RETURN selected_feature_set_id;
END;
$$;

CREATE OR REPLACE FUNCTION activate_ml_feature_set(requested_feature_set_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  affected integer;
BEGIN
  UPDATE ml_feature_sets
  SET status = 'active',
      activated_at = clock_timestamp()
  WHERE feature_set_id = requested_feature_set_id
    AND status = 'draft';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$$;

CREATE OR REPLACE FUNCTION persist_ml_feature_snapshot(
  requested_property_id uuid,
  requested_feature_set_id uuid,
  requested_features jsonb,
  requested_feature_hash text,
  requested_observed_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_feature_set ml_feature_sets%ROWTYPE;
  selected_snapshot_id uuid;
BEGIN
  IF jsonb_typeof(requested_features) <> 'object'
     OR requested_feature_hash !~ '^[a-f0-9]{64}$'
     OR requested_observed_at IS NULL
     OR requested_observed_at > clock_timestamp() + interval '5 minutes' THEN
    RAISE EXCEPTION 'invalid feature snapshot';
  END IF;
  SELECT * INTO selected_feature_set
  FROM ml_feature_sets
  WHERE feature_set_id = requested_feature_set_id
    AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'active feature set is required';
  END IF;

  INSERT INTO ml_feature_snapshots (
    property_id,
    feature_set_id,
    feature_set_name,
    feature_set_version,
    features,
    feature_hash,
    observed_at
  )
  VALUES (
    requested_property_id,
    selected_feature_set.feature_set_id,
    selected_feature_set.feature_set_name,
    selected_feature_set.feature_set_version,
    requested_features,
    requested_feature_hash,
    requested_observed_at
  )
  ON CONFLICT (property_id, feature_set_name, feature_set_version, feature_hash) DO UPDATE
    SET observed_at = GREATEST(ml_feature_snapshots.observed_at, EXCLUDED.observed_at)
  RETURNING feature_snapshot_id INTO selected_snapshot_id;
  RETURN selected_snapshot_id;
END;
$$;

CREATE OR REPLACE FUNCTION activate_ml_model_deployment(
  requested_model_version_id uuid,
  requested_prediction_type text,
  requested_environment text,
  requested_feature_set_id uuid,
  requested_actor_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_deployment_id uuid;
  selected_version ml_model_versions%ROWTYPE;
BEGIN
  IF requested_prediction_type !~ '^[a-z][a-z0-9_]{0,99}$'
     OR requested_environment NOT IN ('staging', 'production', 'shadow') THEN
    RAISE EXCEPTION 'invalid model deployment request';
  END IF;

  SELECT * INTO selected_version
  FROM ml_model_versions
  WHERE model_version_id = requested_model_version_id
  FOR UPDATE;

  IF NOT FOUND
     OR selected_version.status NOT IN ('staging', 'production')
     OR selected_version.runtime_kind IS NULL
     OR selected_version.artifact_sha256 IS NULL
     OR selected_version.artifact_size_bytes IS NULL THEN
    RAISE EXCEPTION 'model version is not deployable';
  END IF;

  IF requested_feature_set_id IS DISTINCT FROM selected_version.feature_set_id THEN
    RAISE EXCEPTION 'deployment feature set does not match model version';
  END IF;
  IF requested_environment = 'production' AND NOT EXISTS (
    SELECT 1
    FROM ml_model_evaluations evaluation
    WHERE evaluation.model_version_id = requested_model_version_id
      AND evaluation.passed
  ) THEN
    RAISE EXCEPTION 'production deployment requires a passed model evaluation';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    requested_prediction_type || ':' || requested_environment,
    0
  ));

  UPDATE ml_model_deployments
  SET status = 'inactive',
      ended_at = clock_timestamp()
  WHERE prediction_type = requested_prediction_type
    AND environment = requested_environment
    AND status = 'active';

  INSERT INTO ml_model_deployments (
    prediction_type,
    environment,
    model_version_id,
    feature_set_id,
    status,
    deployed_by_user_id
  )
  VALUES (
    requested_prediction_type,
    requested_environment,
    requested_model_version_id,
    requested_feature_set_id,
    'active',
    requested_actor_id
  )
  RETURNING model_deployment_id INTO selected_deployment_id;

  IF requested_environment = 'production' THEN
    UPDATE ml_model_versions
    SET status = 'production',
        deployed_at = COALESCE(deployed_at, clock_timestamp())
    WHERE model_version_id = requested_model_version_id;
  END IF;

  RETURN selected_deployment_id;
END;
$$;

CREATE OR REPLACE FUNCTION enqueue_ml_prediction_request(
  requested_property_id uuid,
  requested_prediction_type text,
  requested_feature_snapshot_id uuid,
  requested_idempotency_key text,
  requested_model_version_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_model_version_id uuid;
  selected_request_id uuid;
BEGIN
  IF requested_prediction_type !~ '^[a-z][a-z0-9_]{0,99}$'
     OR requested_idempotency_key !~ '^[A-Za-z0-9:_-]{1,200}$' THEN
    RAISE EXCEPTION 'invalid prediction request';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM ml_feature_snapshots snapshot
    WHERE snapshot.feature_snapshot_id = requested_feature_snapshot_id
      AND snapshot.property_id = requested_property_id
  ) THEN
    RAISE EXCEPTION 'feature snapshot does not belong to property';
  END IF;

  IF requested_model_version_id IS NULL THEN
    SELECT deployment.model_version_id INTO selected_model_version_id
    FROM ml_model_deployments deployment
    WHERE deployment.prediction_type = requested_prediction_type
      AND deployment.environment = 'production'
      AND deployment.status = 'active';
  ELSE
    SELECT version.model_version_id INTO selected_model_version_id
    FROM ml_model_versions version
    WHERE version.model_version_id = requested_model_version_id
      AND version.status IN ('staging', 'production')
      AND version.runtime_kind IS NOT NULL;
  END IF;
  IF selected_model_version_id IS NULL THEN
    RAISE EXCEPTION 'no deployable model is available for prediction type';
  END IF;

  INSERT INTO ml_prediction_requests (
    property_id,
    prediction_type,
    model_version_id,
    feature_snapshot_id,
    idempotency_key
  )
  VALUES (
    requested_property_id,
    requested_prediction_type,
    selected_model_version_id,
    requested_feature_snapshot_id,
    requested_idempotency_key
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING prediction_request_id INTO selected_request_id;

  IF selected_request_id IS NULL THEN
    SELECT request.prediction_request_id INTO selected_request_id
    FROM ml_prediction_requests request
    WHERE request.idempotency_key = requested_idempotency_key
      AND request.property_id = requested_property_id
      AND request.prediction_type = requested_prediction_type
      AND request.model_version_id = selected_model_version_id
      AND request.feature_snapshot_id = requested_feature_snapshot_id;
    IF selected_request_id IS NULL THEN
      RAISE EXCEPTION 'idempotency key was reused with different prediction inputs';
    END IF;
  END IF;

  RETURN selected_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION claim_ml_prediction_requests(
  worker_name text,
  batch_limit integer,
  lease_seconds integer
)
RETURNS TABLE (
  prediction_request_id uuid,
  property_id uuid,
  prediction_type text,
  model_version_id uuid,
  feature_snapshot_id uuid,
  generation bigint,
  features jsonb,
  artifact_uri text,
  artifact_sha256 text,
  artifact_size_bytes integer,
  runtime_kind text,
  feature_set_name text,
  feature_set_version text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF worker_name IS NULL OR btrim(worker_name) = '' OR length(worker_name) > 200
     OR batch_limit < 1 OR batch_limit > 100
     OR lease_seconds < 10 OR lease_seconds > 3600 THEN
    RAISE EXCEPTION 'invalid prediction claim parameters';
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT request.prediction_request_id
    FROM ml_prediction_requests request
    WHERE (
      request.status = 'pending'
      AND request.available_at <= now()
    ) OR (
      request.status = 'processing'
      AND request.lease_expires_at <= now()
    )
    ORDER BY request.available_at, request.prediction_request_id
    FOR UPDATE SKIP LOCKED
    LIMIT batch_limit
  ),
  claimed AS (
    UPDATE ml_prediction_requests request
    SET status = 'processing',
        generation = request.generation + 1,
        attempts = request.attempts + 1,
        claimed_by = worker_name,
        lease_expires_at = now() + make_interval(secs => lease_seconds),
        updated_at = now()
    FROM candidates
    WHERE request.prediction_request_id = candidates.prediction_request_id
    RETURNING request.*
  )
  SELECT
    claimed.prediction_request_id,
    claimed.property_id,
    claimed.prediction_type,
    claimed.model_version_id,
    claimed.feature_snapshot_id,
    claimed.generation,
    snapshot.features,
    version.artifact_uri,
    version.artifact_sha256::text,
    version.artifact_size_bytes,
    version.runtime_kind,
    feature_set.feature_set_name,
    feature_set.feature_set_version
  FROM claimed
  JOIN ml_model_versions version
    ON version.model_version_id = claimed.model_version_id
  JOIN ml_feature_snapshots snapshot
    ON snapshot.feature_snapshot_id = claimed.feature_snapshot_id
  LEFT JOIN ml_feature_sets feature_set
    ON feature_set.feature_set_id = version.feature_set_id;
END;
$$;

CREATE OR REPLACE FUNCTION complete_ml_prediction_request(
  requested_prediction_request_id uuid,
  expected_generation bigint,
  worker_name text,
  requested_numeric_value numeric,
  requested_confidence numeric,
  requested_interval_low numeric,
  requested_interval_high numeric,
  requested_explanation jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_request ml_prediction_requests%ROWTYPE;
  selected_prediction_id uuid;
BEGIN
  IF requested_numeric_value IS NULL
     OR requested_confidence IS NULL
     OR requested_confidence < 0 OR requested_confidence > 1
     OR (
       requested_interval_low IS NOT NULL
       AND requested_interval_high IS NOT NULL
       AND requested_interval_low > requested_interval_high
     )
     OR requested_explanation IS NULL
     OR jsonb_typeof(requested_explanation) <> 'object' THEN
    RAISE EXCEPTION 'invalid prediction output';
  END IF;

  SELECT * INTO selected_request
  FROM ml_prediction_requests request
  WHERE request.prediction_request_id = requested_prediction_request_id
    AND request.generation = expected_generation
    AND request.status = 'processing'
    AND request.claimed_by = worker_name
    AND request.lease_expires_at > now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  INSERT INTO ml_predictions (
    property_id,
    model_version_id,
    feature_snapshot_id,
    prediction_type,
    prediction_value_numeric,
    confidence_score,
    prediction_interval_low,
    prediction_interval_high,
    explanation
  )
  VALUES (
    selected_request.property_id,
    selected_request.model_version_id,
    selected_request.feature_snapshot_id,
    selected_request.prediction_type,
    requested_numeric_value,
    requested_confidence,
    requested_interval_low,
    requested_interval_high,
    requested_explanation
  )
  RETURNING prediction_id INTO selected_prediction_id;

  UPDATE ml_prediction_requests
  SET status = 'completed',
      prediction_id = selected_prediction_id,
      completed_at = now(),
      claimed_by = NULL,
      lease_expires_at = NULL,
      updated_at = now()
  WHERE prediction_request_id = selected_request.prediction_request_id;

  RETURN selected_prediction_id;
END;
$$;

CREATE OR REPLACE FUNCTION fail_ml_prediction_request(
  requested_prediction_request_id uuid,
  expected_generation bigint,
  worker_name text,
  requested_error_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  affected integer;
BEGIN
  IF requested_error_code !~ '^[A-Z0-9_]{1,80}$' THEN
    RAISE EXCEPTION 'error code must be sanitized';
  END IF;

  UPDATE ml_prediction_requests
  SET status = CASE WHEN attempts >= 10 THEN 'dead' ELSE 'pending' END,
      available_at = CASE WHEN attempts >= 10 THEN available_at
        ELSE now() + make_interval(secs => least(900, 5 * (2 ^ least(attempts, 8))::integer))
      END,
      claimed_by = NULL,
      lease_expires_at = NULL,
      last_error_code = requested_error_code,
      updated_at = now()
  WHERE prediction_request_id = requested_prediction_request_id
    AND generation = expected_generation
    AND status = 'processing'
    AND claimed_by = worker_name;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$$;

REVOKE ALL ON TABLE ml_feature_sets, ml_training_runs, ml_model_evaluations,
  ml_model_deployments, ml_prediction_requests, ml_prediction_feedback,
  ml_model_monitoring_metrics FROM PUBLIC;
REVOKE ALL ON FUNCTION register_ml_model_artifact(text, text, text, text, text, uuid, text, text, integer, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION record_ml_model_evaluation(uuid, text, text, text, jsonb, jsonb, boolean, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION register_ml_feature_set(text, text, jsonb, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION activate_ml_feature_set(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION persist_ml_feature_snapshot(uuid, uuid, jsonb, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION activate_ml_model_deployment(uuid, text, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION enqueue_ml_prediction_request(uuid, text, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION claim_ml_prediction_requests(text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION complete_ml_prediction_request(uuid, bigint, text, numeric, numeric, numeric, numeric, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION fail_ml_prediction_request(uuid, bigint, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION enqueue_ml_prediction_request(uuid, text, uuid, text, uuid)
  TO eagleeye_ml_requester;
GRANT EXECUTE ON FUNCTION persist_ml_feature_snapshot(uuid, uuid, jsonb, text, timestamptz)
  TO eagleeye_ml_requester;
GRANT EXECUTE ON FUNCTION claim_ml_prediction_requests(text, integer, integer)
  TO eagleeye_ml_inference;
GRANT EXECUTE ON FUNCTION complete_ml_prediction_request(uuid, bigint, text, numeric, numeric, numeric, numeric, jsonb)
  TO eagleeye_ml_inference;
GRANT EXECUTE ON FUNCTION fail_ml_prediction_request(uuid, bigint, text, text)
  TO eagleeye_ml_inference;
GRANT EXECUTE ON FUNCTION activate_ml_model_deployment(uuid, text, text, uuid, uuid)
  TO eagleeye_ml_operator;
GRANT EXECUTE ON FUNCTION register_ml_model_artifact(text, text, text, text, text, uuid, text, text, integer, text, text, jsonb)
  TO eagleeye_ml_operator;
GRANT EXECUTE ON FUNCTION record_ml_model_evaluation(uuid, text, text, text, jsonb, jsonb, boolean, timestamptz)
  TO eagleeye_ml_operator;
GRANT EXECUTE ON FUNCTION register_ml_feature_set(text, text, jsonb, text, uuid)
  TO eagleeye_ml_operator;
GRANT EXECUTE ON FUNCTION activate_ml_feature_set(uuid)
  TO eagleeye_ml_operator;
