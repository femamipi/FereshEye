-- Deterministic non-production seed fixtures for local development and contract tests.
-- The records intentionally cover Louisiana and California, public-record sources,
-- tenant access control, property ownership, valuation, scoring, and media metadata.

INSERT INTO states (state_id, state_code, state_name)
VALUES
  ('10000000-0000-4000-8000-000000000001', 'LA', 'Louisiana'),
  ('10000000-0000-4000-8000-000000000002', 'CA', 'California')
ON CONFLICT (state_code) DO UPDATE SET state_name = EXCLUDED.state_name;

INSERT INTO counties (county_id, state_id, county_name, fips_code, geometry)
VALUES
  (
    '11000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'Orleans Parish',
    '22071',
    ST_Multi(ST_GeomFromText('POLYGON((-90.14 29.90,-89.92 29.90,-89.92 30.08,-90.14 30.08,-90.14 29.90))', 4326))
  ),
  (
    '11000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000002',
    'Los Angeles County',
    '06037',
    ST_Multi(ST_GeomFromText('POLYGON((-118.95 33.70,-117.65 33.70,-117.65 34.85,-118.95 34.85,-118.95 33.70))', 4326))
  )
ON CONFLICT (fips_code) DO UPDATE
SET county_name = EXCLUDED.county_name,
    geometry = EXCLUDED.geometry,
    updated_at = now();

INSERT INTO municipalities (municipality_id, county_id, name, municipality_type)
VALUES
  ('12000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 'New Orleans', 'city'),
  ('12000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000002', 'Los Angeles', 'city')
ON CONFLICT (municipality_id) DO UPDATE
SET county_id = EXCLUDED.county_id,
    name = EXCLUDED.name,
    municipality_type = EXCLUDED.municipality_type;

INSERT INTO data_sources (
  data_source_id,
  source_name,
  source_type,
  provider_name,
  jurisdiction_level,
  state_id,
  county_id,
  access_method,
  license_type,
  redistribution_allowed,
  commercial_use_allowed,
  refresh_frequency,
  terms_url,
  status
)
VALUES
  (
    '13000000-0000-4000-8000-000000000001',
    'Orleans Parish Assessor Public Records',
    'tax_assessor',
    'Orleans Parish Assessor',
    'county',
    '10000000-0000-4000-8000-000000000001',
    '11000000-0000-4000-8000-000000000001',
    'public_records_portal',
    'public_record_review_required',
    false,
    true,
    interval '1 day',
    'https://qpublic.schneidercorp.com/',
    'active'
  ),
  (
    '13000000-0000-4000-8000-000000000002',
    'Los Angeles County Assessor Public Records',
    'tax_assessor',
    'Los Angeles County Assessor',
    'county',
    '10000000-0000-4000-8000-000000000002',
    '11000000-0000-4000-8000-000000000002',
    'public_records_portal',
    'public_record_review_required',
    false,
    true,
    interval '1 day',
    'https://assessor.lacounty.gov/',
    'active'
  ),
  (
    '13000000-0000-4000-8000-000000000003',
    'Licensed MLS Sample Feed',
    'mls',
    'Licensed Data Vendor',
    'state',
    NULL,
    NULL,
    'licensed_api',
    'licensed_internal_use_only',
    false,
    true,
    interval '15 minutes',
    'https://example.invalid/mls-terms',
    'active'
  )
ON CONFLICT (data_source_id) DO UPDATE
SET source_name = EXCLUDED.source_name,
    source_type = EXCLUDED.source_type,
    provider_name = EXCLUDED.provider_name,
    status = EXCLUDED.status,
    updated_at = now();

INSERT INTO tenants (tenant_id, tenant_name, account_status, subscription_plan, default_state_scope)
VALUES ('20000000-0000-4000-8000-000000000001', 'EagleEye Demo Fund', 'active', 'professional', ARRAY['LA','CA'])
ON CONFLICT (tenant_id) DO UPDATE
SET tenant_name = EXCLUDED.tenant_name,
    account_status = EXCLUDED.account_status,
    subscription_plan = EXCLUDED.subscription_plan,
    default_state_scope = EXCLUDED.default_state_scope,
    updated_at = now();

SELECT set_config('app.tenant_id', '20000000-0000-4000-8000-000000000001', true);

INSERT INTO users (user_id, tenant_id, email, full_name, status, mfa_enabled)
VALUES ('21000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'analyst@eagleeye.local', 'Demo Analyst', 'active', true)
ON CONFLICT (tenant_id, email) DO UPDATE
SET full_name = EXCLUDED.full_name,
    status = EXCLUDED.status,
    mfa_enabled = EXCLUDED.mfa_enabled,
    updated_at = now();

INSERT INTO roles (role_id, tenant_id, role_name, permissions)
VALUES (
  '22000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  'acquisition_manager',
  '{"properties":["read","review","score"],"deals":["read","write"],"admin":false}'::jsonb
)
ON CONFLICT (tenant_id, role_name) DO UPDATE
SET permissions = EXCLUDED.permissions,
    updated_at = now();

INSERT INTO user_roles (user_role_id, user_id, role_id)
VALUES ('23000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001')
ON CONFLICT (user_id, role_id) DO NOTHING;

INSERT INTO listing_sources (listing_source_id, data_source_id, source_name, source_category, license_terms)
VALUES ('30000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000003', 'Licensed MLS Sample Feed', 'mls', '{"internal_use_only":true}'::jsonb)
ON CONFLICT (listing_source_id) DO UPDATE
SET data_source_id = EXCLUDED.data_source_id,
    source_name = EXCLUDED.source_name,
    source_category = EXCLUDED.source_category,
    license_terms = EXCLUDED.license_terms;

INSERT INTO ml_models (model_id, model_name, model_family, prediction_target, owner_team)
VALUES
  ('40000000-0000-4000-8000-000000000001', 'arv_baseline_v1', 'gradient_boosted_trees', 'after_repair_value', 'property-intelligence'),
  ('40000000-0000-4000-8000-000000000002', 'investment_score_baseline_v1', 'scoring_ensemble', 'investment_score', 'property-intelligence'),
  ('40000000-0000-4000-8000-000000000003', 'renovation_vision_baseline_v1', 'computer_vision', 'renovation_scope', 'computer-vision')
ON CONFLICT (model_name) DO UPDATE
SET model_family = EXCLUDED.model_family,
    prediction_target = EXCLUDED.prediction_target,
    owner_team = EXCLUDED.owner_team;

INSERT INTO ml_model_versions (model_version_id, model_id, version_label, artifact_uri, feature_schema, metrics, status, deployed_at)
VALUES
  ('41000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '2026.07.0', 's3://eagleeye-models/arv-baseline/2026.07.0', '{"inputs":["location","beds","baths","sqft","recent_sales"]}'::jsonb, '{"mae":42000,"coverage":0.81}'::jsonb, 'production', now()),
  ('41000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002', '2026.07.0', 's3://eagleeye-models/score-baseline/2026.07.0', '{"inputs":["arv","repairs","distress","risk","market_velocity"]}'::jsonb, '{"auc":0.74,"calibration_error":0.08}'::jsonb, 'production', now()),
  ('41000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000003', '2026.07.0', 's3://eagleeye-models/renovation-vision/2026.07.0', '{"inputs":["property_photos"]}'::jsonb, '{"component_f1":0.69,"cost_mape":0.23}'::jsonb, 'production', now())
ON CONFLICT (model_id, version_label) DO UPDATE
SET artifact_uri = EXCLUDED.artifact_uri,
    feature_schema = EXCLUDED.feature_schema,
    metrics = EXCLUDED.metrics,
    status = EXCLUDED.status,
    deployed_at = EXCLUDED.deployed_at;

INSERT INTO score_profiles (score_profile_id, tenant_id, profile_name, investment_strategy, weights, thresholds, is_default, created_by_user_id)
VALUES (
  '42000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  'Distressed Residential Default',
  'fix_and_flip',
  '{"undervaluation":0.22,"equity":0.15,"repair_risk":0.13,"market_momentum":0.12,"legal_risk":0.10,"competition":0.08,"confidence":0.20}'::jsonb,
  '{"alert_score_min":80,"human_review_score_min":70}'::jsonb,
  true,
  '21000000-0000-4000-8000-000000000001'
)
ON CONFLICT (tenant_id, profile_name) DO UPDATE
SET investment_strategy = EXCLUDED.investment_strategy,
    weights = EXCLUDED.weights,
    thresholds = EXCLUDED.thresholds,
    is_default = EXCLUDED.is_default,
    updated_at = now();
