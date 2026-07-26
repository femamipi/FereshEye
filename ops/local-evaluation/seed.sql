\set ON_ERROR_STOP on
\if :{?local_evaluation}
\else
  \echo 'local_evaluation psql variable is required'
  \quit 1
\endif

SELECT format(
  'ALTER ROLE eagleeye_api WITH LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'api_password'
)
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_api')
\gexec

SELECT format(
  'ALTER ROLE eagleeye_worker WITH LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'worker_password'
)
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_worker')
\gexec

SELECT format(
  'ALTER ROLE eagleeye_search_worker WITH LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'search_password'
)
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_search_worker')
\gexec

BEGIN;
SELECT set_config('app.tenant_id', '20000000-0000-4000-8000-000000000001', true);

INSERT INTO auth_identities (auth_identity_id, user_id, issuer, subject)
VALUES (
  '24000000-0000-4000-8000-000000000002',
  '21000000-0000-4000-8000-000000000001',
  'http://localhost:8080/realms/eagleeye-local',
  '25000000-0000-4000-8000-000000000001'
)
ON CONFLICT (issuer, subject) DO UPDATE
SET user_id = EXCLUDED.user_id, updated_at = now();

INSERT INTO parcels (
  parcel_id, state_id, county_id, apn, fips_code, legal_description, land_use_code,
  zoning_code, parcel_area_sqft, centroid, data_source_id, source_confidence_score, valid_from
)
VALUES (
  '50000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000002',
  '11000000-0000-4000-8000-000000000002',
  'LOCAL-CA-0001',
  '06037',
  'FICTIONAL LOCAL DEVELOPMENT FIXTURE - NOT A REAL PARCEL',
  'RES',
  'R1',
  6120,
  ST_SetSRID(ST_MakePoint(-118.2437, 34.0522), 4326),
  '13000000-0000-4000-8000-000000000002',
  0.8100,
  DATE '2026-01-01'
)
ON CONFLICT (parcel_id) DO UPDATE
SET legal_description = EXCLUDED.legal_description, updated_at = now();

INSERT INTO properties (
  property_id, state_id, county_id, parcel_id, normalized_address, street_number,
  street_name, city, state_code, postal_code, latitude, longitude, geog, geom,
  property_type, year_built, bedrooms, bathrooms, building_sqft, living_sqft,
  lot_sqft, current_occupancy_status, current_lifecycle_stage, data_confidence_score
)
VALUES (
  '51000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000002',
  '11000000-0000-4000-8000-000000000002',
  '50000000-0000-4000-8000-000000000002',
  '900 FICTIONAL EVALUATION AVE LOS ANGELES CA 90012',
  '900',
  'Fictional Evaluation Ave',
  'Los Angeles',
  'CA',
  '90012',
  34.0522000,
  -118.2437000,
  ST_SetSRID(ST_MakePoint(-118.2437, 34.0522), 4326)::geography,
  ST_SetSRID(ST_MakePoint(-118.2437, 34.0522), 4326),
  'single_family',
  1956,
  3,
  2,
  1480,
  1480,
  6120,
  'unknown',
  'qualified',
  0.7900
)
ON CONFLICT (property_id) DO UPDATE
SET normalized_address = EXCLUDED.normalized_address,
    current_lifecycle_stage = EXCLUDED.current_lifecycle_stage,
    data_confidence_score = EXCLUDED.data_confidence_score,
    updated_at = now();

INSERT INTO property_addresses (
  address_id, property_id, address_type, raw_address, normalized_address, street_number,
  street_name, city, state_code, postal_code, geocode_confidence, data_source_id,
  effective_from, is_current
)
VALUES (
  '52000000-0000-4000-8000-000000000002',
  '51000000-0000-4000-8000-000000000002',
  'site',
  '900 Fictional Evaluation Ave, Los Angeles, CA 90012',
  '900 FICTIONAL EVALUATION AVE LOS ANGELES CA 90012',
  '900',
  'Fictional Evaluation Ave',
  'Los Angeles',
  'CA',
  '90012',
  0.8500,
  '13000000-0000-4000-8000-000000000002',
  DATE '2026-01-01',
  true
)
ON CONFLICT (address_id) DO UPDATE SET raw_address = EXCLUDED.raw_address;

UPDATE properties
SET canonical_address_id = '52000000-0000-4000-8000-000000000002'
WHERE property_id = '51000000-0000-4000-8000-000000000002';

INSERT INTO ml_feature_snapshots (
  feature_snapshot_id, property_id, feature_set_name, feature_set_version, features, feature_hash
)
VALUES (
  '80000000-0000-4000-8000-000000000002',
  '51000000-0000-4000-8000-000000000002',
  'investment_scoring',
  'local-evaluation-2026.07',
  '{"fixture_classification":"LOCAL_DEVELOPMENT_ONLY","dom":31,"price_drop_pct":6.2,"estimated_repairs":78000}'::jsonb,
  'local-evaluation-ca-feature-001'
)
ON CONFLICT (feature_snapshot_id) DO UPDATE SET features = EXCLUDED.features;

INSERT INTO valuations (
  valuation_id, property_id, valuation_type, model_version_id, estimated_value, low_value,
  high_value, confidence_score, valuation_date, explanation, feature_snapshot_id
)
VALUES (
  '81000000-0000-4000-8000-000000000002',
  '51000000-0000-4000-8000-000000000002',
  'arv',
  '41000000-0000-4000-8000-000000000001',
  735000,
  680000,
  790000,
  0.7100,
  DATE '2026-07-24',
  '{"fixture_classification":"LOCAL_DEVELOPMENT_ONLY","top_factors":["fictional_comparables","location","condition_discount"]}'::jsonb,
  '80000000-0000-4000-8000-000000000002'
)
ON CONFLICT (valuation_id) DO UPDATE SET estimated_value = EXCLUDED.estimated_value;

INSERT INTO property_scores (
  property_score_id, property_id, tenant_id, model_version_id, unified_score,
  undervaluation_score, distress_score, equity_score, market_momentum_score,
  liquidity_score, repair_risk_score, legal_risk_score, environmental_risk_score,
  climate_risk_score, data_confidence_score, urgency_score,
  acquisition_feasibility_score, explanation
)
VALUES (
  '83000000-0000-4000-8000-000000000002',
  '51000000-0000-4000-8000-000000000002',
  NULL,
  '41000000-0000-4000-8000-000000000002',
  78.500,
  82,
  64,
  76,
  71,
  77,
  66,
  29,
  31,
  48,
  79,
  69,
  72,
  '{"fixture_classification":"LOCAL_DEVELOPMENT_ONLY","reason_codes":["fictional_price_reduction","arv_spread","repair_scope"]}'::jsonb
)
ON CONFLICT (property_score_id) DO UPDATE SET unified_score = EXCLUDED.unified_score;

INSERT INTO risk_assessments (
  risk_assessment_id, property_id, model_version_id, overall_risk_score,
  market_risk_score, valuation_risk_score, repair_risk_score, title_risk_score,
  legal_risk_score, environmental_risk_score, climate_risk_score,
  insurance_risk_score, liquidity_risk_score, data_quality_risk_score, explanation
)
VALUES (
  '84000000-0000-4000-8000-000000000002',
  '51000000-0000-4000-8000-000000000002',
  '41000000-0000-4000-8000-000000000002',
  52,
  49,
  57,
  68,
  30,
  24,
  36,
  45,
  59,
  41,
  21,
  '{"fixture_classification":"LOCAL_DEVELOPMENT_ONLY","primary_risks":["repair_scope","insurance","valuation_range"]}'::jsonb
)
ON CONFLICT (risk_assessment_id) DO UPDATE SET overall_risk_score = EXCLUDED.overall_risk_score;

INSERT INTO leads (
  lead_id, tenant_id, property_id, assigned_to_user_id, lead_status, priority,
  current_score, source_reason, last_reviewed_at
)
VALUES (
  '90000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-000000000001',
  '51000000-0000-4000-8000-000000000002',
  '21000000-0000-4000-8000-000000000001',
  'qualified',
  'medium',
  78.500,
  'LOCAL DEVELOPMENT ONLY: fictional California evaluation opportunity',
  now()
)
ON CONFLICT (tenant_id, property_id) DO UPDATE
SET lead_status = EXCLUDED.lead_status,
    priority = EXCLUDED.priority,
    current_score = EXCLUDED.current_score,
    source_reason = EXCLUDED.source_reason,
    updated_at = now();

INSERT INTO deals (
  deal_id, tenant_id, lead_id, property_id, deal_stage, target_offer_price,
  acquisition_status, owner_user_id
)
VALUES (
  '93000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  '90000000-0000-4000-8000-000000000001',
  '51000000-0000-4000-8000-000000000001',
  'underwriting',
  173000,
  'active',
  '21000000-0000-4000-8000-000000000001'
)
ON CONFLICT (deal_id) DO UPDATE
SET deal_stage = EXCLUDED.deal_stage, target_offer_price = EXCLUDED.target_offer_price;

INSERT INTO workflow_tasks (
  task_id, tenant_id, deal_id, property_id, assigned_to_user_id, task_type, title,
  description, status, priority, due_at, created_by_user_id
)
VALUES (
  '94000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  '93000000-0000-4000-8000-000000000001',
  '51000000-0000-4000-8000-000000000001',
  '21000000-0000-4000-8000-000000000001',
  'due_diligence',
  'Review fictional insurance and repair assumptions',
  'LOCAL DEVELOPMENT ONLY: exercise the existing task workflow.',
  'open',
  'high',
  now() + interval '3 days',
  '21000000-0000-4000-8000-000000000001'
)
ON CONFLICT (task_id) DO UPDATE SET title = EXCLUDED.title, updated_at = now();

INSERT INTO investment_review_cases (
  investment_review_case_id, tenant_id, property_id, lead_id, review_type, status,
  priority, assigned_to_user_id, evidence, due_at
)
VALUES (
  '95000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  '51000000-0000-4000-8000-000000000002',
  '90000000-0000-4000-8000-000000000002',
  'investment_score',
  'open',
  'medium',
  '21000000-0000-4000-8000-000000000001',
  '{"fixture_classification":"LOCAL_DEVELOPMENT_ONLY","reason":"Review fictional California assumptions"}'::jsonb,
  now() + interval '2 days'
)
ON CONFLICT (investment_review_case_id) DO UPDATE
SET evidence = EXCLUDED.evidence, updated_at = now();

SELECT enqueue_property_search_projection('51000000-0000-4000-8000-000000000001');
SELECT enqueue_property_search_projection('51000000-0000-4000-8000-000000000002');

COMMIT;
