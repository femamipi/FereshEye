CREATE TABLE score_profiles (
  score_profile_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  profile_name text NOT NULL,
  investment_strategy text NOT NULL,
  weights jsonb NOT NULL,
  thresholds jsonb,
  is_default boolean NOT NULL DEFAULT false,
  created_by_user_id uuid NOT NULL REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, profile_name)
);

CREATE TABLE ml_predictions (
  prediction_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  model_version_id uuid NOT NULL REFERENCES ml_model_versions(model_version_id),
  feature_snapshot_id uuid REFERENCES ml_feature_snapshots(feature_snapshot_id),
  prediction_type text NOT NULL,
  prediction_value_numeric numeric(18,6),
  prediction_value_text text,
  prediction_value_json jsonb,
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  prediction_interval_low numeric(18,6),
  prediction_interval_high numeric(18,6),
  explanation jsonb,
  predicted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_scores (
  property_score_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES tenants(tenant_id),
  model_version_id uuid REFERENCES ml_model_versions(model_version_id),
  score_profile_id uuid REFERENCES score_profiles(score_profile_id),
  unified_score numeric(6,3) NOT NULL CHECK (unified_score BETWEEN 0 AND 100),
  undervaluation_score numeric(6,3) CHECK (undervaluation_score IS NULL OR undervaluation_score BETWEEN 0 AND 100),
  distress_score numeric(6,3) CHECK (distress_score IS NULL OR distress_score BETWEEN 0 AND 100),
  equity_score numeric(6,3) CHECK (equity_score IS NULL OR equity_score BETWEEN 0 AND 100),
  market_momentum_score numeric(6,3) CHECK (market_momentum_score IS NULL OR market_momentum_score BETWEEN 0 AND 100),
  liquidity_score numeric(6,3) CHECK (liquidity_score IS NULL OR liquidity_score BETWEEN 0 AND 100),
  repair_risk_score numeric(6,3) CHECK (repair_risk_score IS NULL OR repair_risk_score BETWEEN 0 AND 100),
  legal_risk_score numeric(6,3) CHECK (legal_risk_score IS NULL OR legal_risk_score BETWEEN 0 AND 100),
  environmental_risk_score numeric(6,3) CHECK (environmental_risk_score IS NULL OR environmental_risk_score BETWEEN 0 AND 100),
  climate_risk_score numeric(6,3) CHECK (climate_risk_score IS NULL OR climate_risk_score BETWEEN 0 AND 100),
  data_confidence_score numeric(6,3) CHECK (data_confidence_score IS NULL OR data_confidence_score BETWEEN 0 AND 100),
  urgency_score numeric(6,3) CHECK (urgency_score IS NULL OR urgency_score BETWEEN 0 AND 100),
  acquisition_feasibility_score numeric(6,3) CHECK (acquisition_feasibility_score IS NULL OR acquisition_feasibility_score BETWEEN 0 AND 100),
  explanation jsonb,
  scored_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE risk_assessments (
  risk_assessment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  model_version_id uuid REFERENCES ml_model_versions(model_version_id),
  overall_risk_score numeric(6,3) NOT NULL CHECK (overall_risk_score BETWEEN 0 AND 100),
  market_risk_score numeric(6,3),
  valuation_risk_score numeric(6,3),
  repair_risk_score numeric(6,3),
  title_risk_score numeric(6,3),
  legal_risk_score numeric(6,3),
  environmental_risk_score numeric(6,3),
  climate_risk_score numeric(6,3),
  insurance_risk_score numeric(6,3),
  liquidity_risk_score numeric(6,3),
  financing_risk_score numeric(6,3),
  data_quality_risk_score numeric(6,3),
  compliance_risk_score numeric(6,3),
  explanation jsonb,
  assessed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE risk_factors (
  risk_factor_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  risk_assessment_id uuid NOT NULL REFERENCES risk_assessments(risk_assessment_id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  risk_category text NOT NULL,
  risk_factor text NOT NULL,
  severity text,
  confidence_score numeric(5,4),
  evidence jsonb,
  mitigation_recommendation text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_score_profiles_strategy ON score_profiles(tenant_id, investment_strategy);
CREATE INDEX idx_ml_predictions_property_type_date ON ml_predictions(property_id, prediction_type, predicted_at DESC);
CREATE INDEX idx_property_scores_property_date ON property_scores(property_id, scored_at DESC);
CREATE INDEX idx_property_scores_tenant_score ON property_scores(tenant_id, unified_score DESC);
CREATE INDEX idx_property_scores_high ON property_scores(property_id, scored_at DESC) WHERE unified_score >= 80;
CREATE INDEX idx_risk_assessments_property_date ON risk_assessments(property_id, assessed_at DESC);
CREATE INDEX idx_risk_factors_property_category ON risk_factors(property_id, risk_category);
