DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_vision_worker') THEN
    CREATE ROLE eagleeye_vision_worker
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_vision_operator') THEN
    CREATE ROLE eagleeye_vision_operator
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_vision_reviewer') THEN
    CREATE ROLE eagleeye_vision_reviewer
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE vision_cost_catalogs (
  vision_cost_catalog_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  catalog_version text NOT NULL CHECK (catalog_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  state_code char(2) NOT NULL CHECK (state_code IN ('LA', 'CA')),
  effective_from date NOT NULL,
  effective_to date CHECK (effective_to IS NULL OR effective_to >= effective_from),
  status text NOT NULL CHECK (status IN ('draft', 'active', 'retired')),
  source_description text NOT NULL CHECK (length(source_description) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (catalog_version, state_code)
);

CREATE TABLE vision_cost_catalog_items (
  vision_cost_catalog_item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vision_cost_catalog_id uuid NOT NULL REFERENCES vision_cost_catalogs(vision_cost_catalog_id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN (
    'roof', 'foundation', 'kitchen', 'bathrooms', 'windows', 'electrical',
    'hvac', 'plumbing', 'flooring', 'exterior', 'landscaping', 'mold',
    'water_damage', 'structural_concerns'
  )),
  cost_basis text NOT NULL CHECK (cost_basis IN ('finding', 'sqft', 'quantity')),
  low_unit_cost numeric(14,2) NOT NULL CHECK (low_unit_cost >= 0),
  base_unit_cost numeric(14,2) NOT NULL CHECK (base_unit_cost >= low_unit_cost),
  high_unit_cost numeric(14,2) NOT NULL CHECK (high_unit_cost >= base_unit_cost),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vision_cost_catalog_id, category)
);

CREATE UNIQUE INDEX uq_vision_cost_catalog_active_state
  ON vision_cost_catalogs(state_code)
  WHERE status = 'active';

CREATE TABLE vision_analyses (
  vision_analysis_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  image_id uuid NOT NULL REFERENCES property_images(image_id) ON DELETE CASCADE,
  model_version_id uuid NOT NULL REFERENCES ml_model_versions(model_version_id),
  schema_version integer NOT NULL CHECK (schema_version = 1),
  image_view text NOT NULL CHECK (image_view IN (
    'front_exterior', 'rear_exterior', 'roof', 'kitchen', 'bathroom',
    'interior', 'foundation', 'mechanical', 'other'
  )),
  quality_score numeric(5,4) NOT NULL CHECK (quality_score BETWEEN 0 AND 1),
  finding_count integer NOT NULL CHECK (finding_count BETWEEN 0 AND 500),
  result_sha256 char(64) NOT NULL CHECK (result_sha256 ~ '^[a-f0-9]{64}$'),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (tenant_id, idempotency_key),
  UNIQUE NULLS NOT DISTINCT (image_id, model_version_id, idempotency_key)
);

ALTER TABLE vision_findings
  ADD COLUMN tenant_id uuid REFERENCES tenants(tenant_id),
  ADD COLUMN vision_analysis_id uuid REFERENCES vision_analyses(vision_analysis_id) ON DELETE CASCADE,
  ADD COLUMN renovation_category text,
  ADD COLUMN scope_key text,
  ADD COLUMN severity_score numeric(5,4),
  ADD COLUMN quantity numeric(14,4),
  ADD CONSTRAINT ck_vision_findings_category CHECK (renovation_category IS NULL OR renovation_category IN (
    'roof', 'foundation', 'kitchen', 'bathrooms', 'windows', 'electrical',
    'hvac', 'plumbing', 'flooring', 'exterior', 'landscaping', 'mold',
    'water_damage', 'structural_concerns'
  )),
  ADD CONSTRAINT ck_vision_findings_scope
    CHECK (scope_key IS NULL OR length(scope_key) BETWEEN 1 AND 100),
  ADD CONSTRAINT ck_vision_findings_severity_score
    CHECK (severity_score IS NULL OR severity_score BETWEEN 0 AND 1),
  ADD CONSTRAINT ck_vision_findings_quantity
    CHECK (quantity IS NULL OR quantity > 0);

CREATE TABLE vision_renovation_estimates (
  vision_renovation_estimate_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  model_version_id uuid NOT NULL REFERENCES ml_model_versions(model_version_id),
  vision_cost_catalog_id uuid NOT NULL REFERENCES vision_cost_catalogs(vision_cost_catalog_id),
  estimate_date date NOT NULL,
  estimated_cost numeric(14,2) NOT NULL CHECK (estimated_cost >= 0),
  low_cost numeric(14,2) NOT NULL CHECK (low_cost >= 0 AND low_cost <= estimated_cost),
  high_cost numeric(14,2) NOT NULL CHECK (high_cost >= estimated_cost),
  confidence_score numeric(5,4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  risk_level text NOT NULL CHECK (risk_level IN ('low', 'moderate', 'high', 'critical')),
  human_review_required boolean NOT NULL,
  review_reasons jsonb NOT NULL CHECK (jsonb_typeof(review_reasons) = 'array'),
  image_count integer NOT NULL CHECK (image_count BETWEEN 1 AND 100),
  view_coverage numeric(5,4) NOT NULL CHECK (view_coverage BETWEEN 0 AND 1),
  breakdown jsonb NOT NULL CHECK (jsonb_typeof(breakdown) = 'array'),
  explanation jsonb NOT NULL CHECK (jsonb_typeof(explanation) = 'object'),
  result_sha256 char(64) NOT NULL CHECK (result_sha256 ~ '^[a-f0-9]{64}$'),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (tenant_id, idempotency_key)
);

CREATE TABLE vision_estimate_images (
  vision_renovation_estimate_id uuid NOT NULL REFERENCES vision_renovation_estimates(vision_renovation_estimate_id) ON DELETE CASCADE,
  image_id uuid NOT NULL REFERENCES property_images(image_id) ON DELETE CASCADE,
  vision_analysis_id uuid NOT NULL REFERENCES vision_analyses(vision_analysis_id),
  PRIMARY KEY (vision_renovation_estimate_id, image_id)
);

CREATE TABLE vision_review_decisions (
  vision_review_decision_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  vision_renovation_estimate_id uuid NOT NULL REFERENCES vision_renovation_estimates(vision_renovation_estimate_id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('confirmed', 'corrected', 'rejected', 'inspection_required')),
  corrected_estimate numeric(14,2) CHECK (corrected_estimate IS NULL OR corrected_estimate >= 0),
  corrected_breakdown jsonb CHECK (corrected_breakdown IS NULL OR jsonb_typeof(corrected_breakdown) = 'array'),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  reviewed_by_user_id uuid NOT NULL REFERENCES users(user_id),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (decision = 'corrected' AND corrected_estimate IS NOT NULL)
    OR (decision <> 'corrected' AND corrected_estimate IS NULL)
  )
);

ALTER TABLE vision_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE vision_analyses FORCE ROW LEVEL SECURITY;
ALTER TABLE vision_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE vision_findings FORCE ROW LEVEL SECURITY;
ALTER TABLE vision_renovation_estimates ENABLE ROW LEVEL SECURITY;
ALTER TABLE vision_renovation_estimates FORCE ROW LEVEL SECURITY;
ALTER TABLE vision_estimate_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE vision_estimate_images FORCE ROW LEVEL SECURITY;
ALTER TABLE vision_review_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE vision_review_decisions FORCE ROW LEVEL SECURITY;

CREATE POLICY vision_analyses_tenant ON vision_analyses
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id());
CREATE POLICY vision_findings_tenant ON vision_findings
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id());
CREATE POLICY vision_estimates_tenant ON vision_renovation_estimates
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id());
CREATE POLICY vision_estimate_images_tenant ON vision_estimate_images
  USING (EXISTS (
    SELECT 1 FROM vision_renovation_estimates estimate
    WHERE estimate.vision_renovation_estimate_id = vision_estimate_images.vision_renovation_estimate_id
      AND (estimate.tenant_id IS NULL OR estimate.tenant_id = app_current_tenant_id())
  ));
CREATE POLICY vision_reviews_tenant ON vision_review_decisions
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE INDEX idx_vision_analyses_property_created
  ON vision_analyses(property_id, created_at DESC);
CREATE INDEX idx_vision_analyses_image_model
  ON vision_analyses(image_id, model_version_id, created_at DESC);
CREATE INDEX idx_vision_estimates_property_created
  ON vision_renovation_estimates(property_id, created_at DESC);
CREATE INDEX idx_vision_reviews_estimate_created
  ON vision_review_decisions(vision_renovation_estimate_id, reviewed_at DESC);

CREATE OR REPLACE FUNCTION register_vision_cost_catalog(
  requested_version text,
  requested_state_code text,
  requested_effective_from date,
  requested_source_description text,
  requested_items jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_catalog_id uuid;
  inserted_count integer;
BEGIN
  IF requested_version !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'
     OR requested_state_code NOT IN ('LA', 'CA')
     OR requested_effective_from IS NULL
     OR length(requested_source_description) NOT BETWEEN 1 AND 1000
     OR jsonb_typeof(requested_items) <> 'array'
     OR jsonb_array_length(requested_items) <> 14 THEN
    RAISE EXCEPTION 'invalid vision cost catalog';
  END IF;
  INSERT INTO vision_cost_catalogs (
    catalog_version, state_code, effective_from, status, source_description
  )
  VALUES (
    requested_version, requested_state_code, requested_effective_from, 'draft',
    requested_source_description
  )
  RETURNING vision_cost_catalog_id INTO selected_catalog_id;

  INSERT INTO vision_cost_catalog_items (
    vision_cost_catalog_id, category, cost_basis, low_unit_cost,
    base_unit_cost, high_unit_cost
  )
  SELECT selected_catalog_id, item.category, item.cost_basis, item.low_unit_cost,
    item.base_unit_cost, item.high_unit_cost
  FROM jsonb_to_recordset(requested_items) AS item(
    category text, cost_basis text, low_unit_cost numeric,
    base_unit_cost numeric, high_unit_cost numeric
  );
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 14 THEN RAISE EXCEPTION 'vision cost catalog must cover all categories'; END IF;
  RETURN selected_catalog_id;
END;
$$;

CREATE OR REPLACE FUNCTION persist_vision_analysis(
  requested_image_id uuid,
  requested_model_version_id uuid,
  requested_schema_version integer,
  requested_image_view text,
  requested_quality numeric,
  requested_findings jsonb,
  requested_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_image property_images%ROWTYPE;
  selected_analysis_id uuid;
  inserted_count integer;
  requested_result_sha256 text;
  existing vision_analyses%ROWTYPE;
BEGIN
  IF requested_schema_version <> 1
     OR requested_quality NOT BETWEEN 0 AND 1
     OR requested_image_view NOT IN (
       'front_exterior', 'rear_exterior', 'roof', 'kitchen', 'bathroom',
       'interior', 'foundation', 'mechanical', 'other'
     )
     OR jsonb_typeof(requested_findings) <> 'array'
     OR jsonb_array_length(requested_findings) > 500
     OR requested_idempotency_key !~ '^[A-Za-z0-9:_-]{1,200}$' THEN
    RAISE EXCEPTION 'invalid vision analysis';
  END IF;
  SELECT * INTO selected_image FROM property_images WHERE image_id = requested_image_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'vision image not found'; END IF;
  requested_result_sha256 := encode(digest(
    convert_to(
      requested_schema_version::text || ':' || requested_image_view || ':' ||
      requested_quality::text || ':' || requested_findings::text,
      'UTF8'
    ),
    'sha256'
  ), 'hex');

  INSERT INTO vision_analyses (
    tenant_id, property_id, image_id, model_version_id, schema_version,
    image_view, quality_score, finding_count, result_sha256, idempotency_key
  )
  VALUES (
    selected_image.tenant_id, selected_image.property_id, requested_image_id,
    requested_model_version_id, 1, requested_image_view, requested_quality,
    jsonb_array_length(requested_findings), requested_result_sha256, requested_idempotency_key
  )
  ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
  RETURNING vision_analysis_id INTO selected_analysis_id;
  IF selected_analysis_id IS NULL THEN
    SELECT * INTO existing
    FROM vision_analyses
    WHERE tenant_id IS NOT DISTINCT FROM selected_image.tenant_id
      AND idempotency_key = requested_idempotency_key;
    IF existing.image_id IS DISTINCT FROM requested_image_id
       OR existing.model_version_id IS DISTINCT FROM requested_model_version_id
       OR existing.result_sha256::text <> requested_result_sha256 THEN
      RAISE EXCEPTION 'vision idempotency key was reused with different inputs';
    END IF;
    RETURN existing.vision_analysis_id;
  END IF;

  INSERT INTO vision_findings (
    tenant_id, vision_analysis_id, image_id, property_id, model_version_id,
    finding_type, renovation_category, severity, severity_score, confidence_score, bounding_box,
    scope_key, quantity, explanation
  )
  SELECT
    selected_image.tenant_id, selected_analysis_id, requested_image_id,
    selected_image.property_id, requested_model_version_id, finding.category, finding.category,
    CASE
      WHEN finding.severity_score >= 0.8 THEN 'critical'
      WHEN finding.severity_score >= 0.6 THEN 'high'
      WHEN finding.severity_score >= 0.3 THEN 'moderate'
      ELSE 'low'
    END,
    finding.severity_score, finding.confidence_score, finding.bounding_box,
    finding.scope_key, finding.quantity, finding.evidence
  FROM jsonb_to_recordset(requested_findings) AS finding(
    category text, scope_key text, severity_score numeric, confidence_score numeric,
    quantity numeric, bounding_box jsonb, evidence text
  );
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> jsonb_array_length(requested_findings) THEN
    RAISE EXCEPTION 'vision finding persistence was incomplete';
  END IF;
  RETURN selected_analysis_id;
END;
$$;

CREATE OR REPLACE FUNCTION persist_vision_renovation_estimate(
  requested_property_id uuid,
  requested_model_version_id uuid,
  requested_catalog_id uuid,
  requested_estimate_date date,
  requested_estimate numeric,
  requested_low numeric,
  requested_high numeric,
  requested_confidence numeric,
  requested_risk_level text,
  requested_review_required boolean,
  requested_review_reasons jsonb,
  requested_view_coverage numeric,
  requested_breakdown jsonb,
  requested_explanation jsonb,
  requested_analysis_ids jsonb,
  requested_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_tenant_id uuid;
  selected_estimate_id uuid;
  evidence_count integer;
  evidence_tenant_count integer;
  requested_result_sha256 text;
  existing vision_renovation_estimates%ROWTYPE;
BEGIN
  IF requested_estimate < 0 OR requested_low < 0 OR requested_low > requested_estimate
     OR requested_high < requested_estimate
     OR requested_confidence NOT BETWEEN 0 AND 1
     OR requested_estimate_date IS NULL
     OR requested_risk_level NOT IN ('low', 'moderate', 'high', 'critical')
     OR jsonb_typeof(requested_review_reasons) <> 'array'
     OR requested_view_coverage NOT BETWEEN 0 AND 1
     OR jsonb_typeof(requested_breakdown) <> 'array'
     OR jsonb_typeof(requested_explanation) <> 'object'
     OR jsonb_typeof(requested_analysis_ids) <> 'array'
     OR jsonb_array_length(requested_analysis_ids) NOT BETWEEN 1 AND 100
     OR requested_idempotency_key !~ '^[A-Za-z0-9:_-]{1,200}$' THEN
    RAISE EXCEPTION 'invalid vision renovation estimate';
  END IF;
  SELECT max(analysis.tenant_id::text)::uuid,
    count(DISTINCT COALESCE(analysis.tenant_id::text, 'GLOBAL')), count(*)
  INTO selected_tenant_id, evidence_tenant_count, evidence_count
  FROM vision_analyses analysis
  JOIN jsonb_array_elements_text(requested_analysis_ids) id
    ON analysis.vision_analysis_id = id::uuid
  WHERE analysis.property_id = requested_property_id
    AND analysis.model_version_id = requested_model_version_id;
  IF evidence_count <> jsonb_array_length(requested_analysis_ids)
     OR evidence_tenant_count <> 1 THEN
    RAISE EXCEPTION 'vision estimate evidence does not match property and model';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM vision_cost_catalogs catalog
    WHERE catalog.vision_cost_catalog_id = requested_catalog_id
      AND catalog.status IN ('active', 'retired')
      AND catalog.effective_from <= requested_estimate_date
      AND (catalog.effective_to IS NULL OR catalog.effective_to >= requested_estimate_date)
  ) THEN
    RAISE EXCEPTION 'active effective vision cost catalog is required';
  END IF;
  requested_result_sha256 := encode(digest(
    convert_to(
      requested_estimate::text || ':' || requested_low::text || ':' ||
      requested_high::text || ':' || requested_confidence::text || ':' ||
      requested_risk_level || ':' || requested_review_required::text || ':' ||
      requested_review_reasons::text || ':' || requested_view_coverage::text || ':' ||
      requested_breakdown::text || ':' || requested_explanation::text || ':' ||
      requested_analysis_ids::text || ':' || requested_estimate_date::text,
      'UTF8'
    ),
    'sha256'
  ), 'hex');

  INSERT INTO vision_renovation_estimates (
    tenant_id, property_id, model_version_id, vision_cost_catalog_id, estimate_date,
    estimated_cost, low_cost, high_cost, confidence_score, risk_level,
    human_review_required, review_reasons, image_count, view_coverage,
    breakdown, explanation, result_sha256, idempotency_key
  )
  VALUES (
    selected_tenant_id, requested_property_id, requested_model_version_id,
    requested_catalog_id, requested_estimate_date, requested_estimate, requested_low, requested_high,
    requested_confidence, requested_risk_level, requested_review_required,
    requested_review_reasons, jsonb_array_length(requested_analysis_ids),
    requested_view_coverage, requested_breakdown, requested_explanation, requested_result_sha256,
    requested_idempotency_key
  )
  ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
  RETURNING vision_renovation_estimate_id INTO selected_estimate_id;
  IF selected_estimate_id IS NULL THEN
    SELECT * INTO existing
    FROM vision_renovation_estimates
    WHERE tenant_id IS NOT DISTINCT FROM selected_tenant_id
      AND idempotency_key = requested_idempotency_key;
    IF existing.property_id IS DISTINCT FROM requested_property_id
       OR existing.model_version_id IS DISTINCT FROM requested_model_version_id
       OR existing.vision_cost_catalog_id IS DISTINCT FROM requested_catalog_id
       OR existing.result_sha256::text <> requested_result_sha256 THEN
      RAISE EXCEPTION 'vision estimate idempotency key was reused with different inputs';
    END IF;
    RETURN existing.vision_renovation_estimate_id;
  END IF;

  INSERT INTO vision_estimate_images (
    vision_renovation_estimate_id, image_id, vision_analysis_id
  )
  SELECT selected_estimate_id, analysis.image_id, analysis.vision_analysis_id
  FROM vision_analyses analysis
  JOIN jsonb_array_elements_text(requested_analysis_ids) id
    ON analysis.vision_analysis_id = id::uuid;
  RETURN selected_estimate_id;
END;
$$;

CREATE OR REPLACE FUNCTION activate_vision_cost_catalog(requested_catalog_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected vision_cost_catalogs%ROWTYPE;
BEGIN
  SELECT * INTO selected
  FROM vision_cost_catalogs
  WHERE vision_cost_catalog_id = requested_catalog_id
    AND status = 'draft'
  FOR UPDATE;
  IF NOT FOUND OR (
    SELECT count(*) FROM vision_cost_catalog_items
    WHERE vision_cost_catalog_id = requested_catalog_id
  ) <> 14 THEN
    RETURN false;
  END IF;
  UPDATE vision_cost_catalogs
  SET status = 'retired', effective_to = GREATEST(effective_from, selected.effective_from - 1)
  WHERE state_code = selected.state_code AND status = 'active';
  UPDATE vision_cost_catalogs SET status = 'active'
  WHERE vision_cost_catalog_id = requested_catalog_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION record_vision_review(
  requested_estimate_id uuid,
  requested_decision text,
  requested_corrected_estimate numeric,
  requested_corrected_breakdown jsonb,
  requested_notes text,
  requested_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_tenant_id uuid := app_current_tenant_id();
  selected_review_id uuid;
BEGIN
  IF selected_tenant_id IS NULL
     OR requested_decision NOT IN ('confirmed', 'corrected', 'rejected', 'inspection_required')
     OR (requested_decision = 'corrected') IS DISTINCT FROM (requested_corrected_estimate IS NOT NULL)
     OR requested_corrected_estimate < 0
     OR (requested_corrected_breakdown IS NOT NULL AND jsonb_typeof(requested_corrected_breakdown) <> 'array')
     OR length(COALESCE(requested_notes, '')) > 2000
     OR NOT EXISTS (
       SELECT 1 FROM users
       WHERE user_id = requested_user_id AND tenant_id = selected_tenant_id AND status = 'active'
     )
     OR NOT EXISTS (
       SELECT 1 FROM vision_renovation_estimates
       WHERE vision_renovation_estimate_id = requested_estimate_id
         AND tenant_id = selected_tenant_id
     ) THEN
    RAISE EXCEPTION 'invalid vision review';
  END IF;
  INSERT INTO vision_review_decisions (
    tenant_id, vision_renovation_estimate_id, decision, corrected_estimate,
    corrected_breakdown, notes, reviewed_by_user_id
  )
  VALUES (
    selected_tenant_id, requested_estimate_id, requested_decision,
    requested_corrected_estimate, requested_corrected_breakdown, requested_notes,
    requested_user_id
  )
  RETURNING vision_review_decision_id INTO selected_review_id;
  RETURN selected_review_id;
END;
$$;

REVOKE ALL ON TABLE vision_cost_catalogs, vision_cost_catalog_items, vision_analyses,
  vision_findings, vision_renovation_estimates, vision_estimate_images,
  vision_review_decisions FROM PUBLIC;
REVOKE ALL ON FUNCTION register_vision_cost_catalog(text, text, date, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION activate_vision_cost_catalog(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION persist_vision_analysis(uuid, uuid, integer, text, numeric, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION persist_vision_renovation_estimate(uuid, uuid, uuid, date, numeric, numeric, numeric, numeric, text, boolean, jsonb, numeric, jsonb, jsonb, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION record_vision_review(uuid, text, numeric, jsonb, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION register_vision_cost_catalog(text, text, date, text, jsonb)
  TO eagleeye_vision_operator;
GRANT EXECUTE ON FUNCTION activate_vision_cost_catalog(uuid)
  TO eagleeye_vision_operator;
GRANT EXECUTE ON FUNCTION persist_vision_analysis(uuid, uuid, integer, text, numeric, jsonb, text)
  TO eagleeye_vision_worker;
GRANT EXECUTE ON FUNCTION persist_vision_renovation_estimate(uuid, uuid, uuid, date, numeric, numeric, numeric, numeric, text, boolean, jsonb, numeric, jsonb, jsonb, jsonb, text)
  TO eagleeye_vision_worker;
GRANT EXECUTE ON FUNCTION record_vision_review(uuid, text, numeric, jsonb, text, uuid)
  TO eagleeye_vision_reviewer;
