CREATE TABLE ml_models (
  model_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_name text NOT NULL UNIQUE,
  model_family text NOT NULL,
  prediction_target text NOT NULL,
  owner_team text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ml_model_versions (
  model_version_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id uuid NOT NULL REFERENCES ml_models(model_id) ON DELETE CASCADE,
  version_label text NOT NULL,
  artifact_uri text,
  training_dataset_uri text,
  feature_schema jsonb,
  metrics jsonb,
  status text NOT NULL CHECK (status IN ('training','staging','production','retired','failed')),
  deployed_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (model_id, version_label)
);

CREATE TABLE ml_feature_snapshots (
  feature_snapshot_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  feature_set_name text NOT NULL,
  feature_set_version text NOT NULL,
  features jsonb NOT NULL,
  feature_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE valuations (
  valuation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  valuation_type text NOT NULL CHECK (valuation_type IN ('market_value','arv','rental_value','liquidation_value','auction_value','tax_assessed_proxy')),
  model_version_id uuid REFERENCES ml_model_versions(model_version_id),
  estimated_value numeric(14,2) NOT NULL CHECK (estimated_value >= 0),
  low_value numeric(14,2),
  high_value numeric(14,2),
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  valuation_date date NOT NULL,
  explanation jsonb,
  feature_snapshot_id uuid REFERENCES ml_feature_snapshots(feature_snapshot_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE comparable_sales_sets (
  comp_set_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  valuation_id uuid REFERENCES valuations(valuation_id),
  comp_model_version_id uuid REFERENCES ml_model_versions(model_version_id),
  strategy text,
  generated_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES users(user_id),
  parameters jsonb
);

CREATE TABLE comparable_sales (
  comparable_sale_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comp_set_id uuid NOT NULL REFERENCES comparable_sales_sets(comp_set_id) ON DELETE CASCADE,
  subject_property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  comparable_property_id uuid NOT NULL REFERENCES properties(property_id),
  sale_id uuid NOT NULL REFERENCES property_sales(sale_id),
  distance_miles numeric(8,4),
  similarity_score numeric(5,4) NOT NULL CHECK (similarity_score BETWEEN 0 AND 1),
  adjusted_sale_price numeric(14,2),
  gross_adjustment_amount numeric(14,2),
  net_adjustment_amount numeric(14,2),
  adjustment_details jsonb,
  rank_order int NOT NULL,
  included_in_valuation boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (comp_set_id, comparable_property_id, sale_id)
);

CREATE TABLE underwriting_scenarios (
  scenario_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  created_by_user_id uuid NOT NULL REFERENCES users(user_id),
  strategy text NOT NULL,
  scenario_name text,
  purchase_price numeric(14,2),
  closing_costs numeric(14,2),
  repair_cost numeric(14,2),
  arv numeric(14,2),
  rent_monthly numeric(14,2),
  holding_period_months int,
  financing_amount numeric(14,2),
  interest_rate numeric(8,5),
  loan_term_months int,
  projected_roi numeric(10,4),
  projected_irr numeric(10,4),
  projected_npv numeric(14,2),
  cash_on_cash_return numeric(10,4),
  cap_rate numeric(10,4),
  dscr numeric(10,4),
  max_allowable_offer numeric(14,2),
  risk_adjusted_return numeric(10,4),
  assumptions jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rent_estimates (
  rent_estimate_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  model_version_id uuid REFERENCES ml_model_versions(model_version_id),
  estimate_date date NOT NULL,
  monthly_rent_estimate numeric(14,2) NOT NULL,
  low_rent numeric(14,2),
  high_rent numeric(14,2),
  confidence_score numeric(5,4),
  assumptions jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE renovation_projects (
  renovation_project_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  deal_id uuid,
  project_status text NOT NULL,
  scope_summary text,
  estimated_budget numeric(14,2),
  approved_budget numeric(14,2),
  actual_cost numeric(14,2),
  start_date date,
  estimated_completion_date date,
  actual_completion_date date,
  created_by_user_id uuid NOT NULL REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE renovation_line_items (
  renovation_line_item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  renovation_project_id uuid NOT NULL REFERENCES renovation_projects(renovation_project_id) ON DELETE CASCADE,
  category text NOT NULL,
  description text,
  estimated_cost numeric(14,2),
  approved_cost numeric(14,2),
  actual_cost numeric(14,2),
  vendor_name text,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE permits (
  permit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  permit_number text,
  permit_type text,
  permit_status text,
  description text,
  estimated_cost numeric(14,2),
  contractor_name text,
  issued_date date,
  completed_date date,
  expiration_date date,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE insurance_estimates (
  insurance_estimate_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  estimate_type text NOT NULL,
  annual_premium_estimate numeric(14,2),
  monthly_premium_estimate numeric(14,2),
  deductible_estimate numeric(14,2),
  carrier_name text,
  insurability_status text,
  coverage_limit numeric(14,2),
  wind_hail_required boolean,
  flood_required boolean,
  wildfire_surcharge numeric(14,2),
  confidence_score numeric(5,4),
  assumptions jsonb,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE insurance_claim_indicators (
  insurance_claim_indicator_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  claim_type text,
  claim_date date,
  estimated_claim_amount numeric(14,2),
  claim_confidence_score numeric(5,4),
  licensed_source_only boolean NOT NULL DEFAULT true,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_ml_model_versions_model_status ON ml_model_versions(model_id, status);
CREATE INDEX idx_ml_feature_snapshots_property_date ON ml_feature_snapshots(property_id, created_at DESC);
CREATE INDEX idx_ml_feature_snapshots_features ON ml_feature_snapshots USING gin(features jsonb_path_ops);
CREATE INDEX idx_valuations_property_date ON valuations(property_id, valuation_date DESC);
CREATE INDEX idx_valuations_type_date ON valuations(valuation_type, valuation_date DESC);
CREATE INDEX idx_comparable_sets_property_date ON comparable_sales_sets(subject_property_id, generated_at DESC);
CREATE INDEX idx_comparable_sales_set_rank ON comparable_sales(comp_set_id, rank_order);
CREATE INDEX idx_underwriting_tenant_property ON underwriting_scenarios(tenant_id, property_id, created_at DESC);
CREATE INDEX idx_rent_estimates_property_date ON rent_estimates(property_id, estimate_date DESC);
CREATE INDEX idx_renovation_projects_property ON renovation_projects(property_id, created_at DESC);
CREATE INDEX idx_renovation_line_items_project ON renovation_line_items(renovation_project_id, category);
CREATE INDEX idx_permits_property_date ON permits(property_id, issued_date DESC);
CREATE INDEX idx_permits_description ON permits USING gin(description gin_trgm_ops);
CREATE INDEX idx_insurance_estimates_property ON insurance_estimates(property_id, created_at DESC);
