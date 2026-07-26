-- Relational property fixture spanning property history, owner history, market history,
-- The seed runner uses a transaction, so this setting is limited to fixture execution.
SELECT set_config('app.tenant_id', '20000000-0000-4000-8000-000000000001', true);

-- Relational property fixture spanning property history, owner history, market history,
-- valuation, scoring, risk, workflow, image metadata, and vision output.

INSERT INTO parcels (
  parcel_id,
  state_id,
  county_id,
  apn,
  fips_code,
  legal_description,
  land_use_code,
  zoning_code,
  parcel_area_sqft,
  centroid,
  data_source_id,
  source_confidence_score,
  valid_from
)
VALUES (
  '50000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '11000000-0000-4000-8000-000000000001',
  '38W123456',
  '22071',
  'SQ 001 LOT A SAMPLE FIXTURE',
  'RES',
  'HU-RD2',
  4356.00,
  ST_SetSRID(ST_MakePoint(-90.0715, 29.9511), 4326),
  '13000000-0000-4000-8000-000000000001',
  0.9200,
  DATE '2024-01-01'
)
ON CONFLICT (parcel_id) DO UPDATE
SET apn = EXCLUDED.apn,
    legal_description = EXCLUDED.legal_description,
    centroid = EXCLUDED.centroid,
    updated_at = now();

INSERT INTO properties (
  property_id,
  state_id,
  county_id,
  parcel_id,
  normalized_address,
  street_number,
  street_name,
  city,
  state_code,
  postal_code,
  latitude,
  longitude,
  geog,
  geom,
  property_type,
  year_built,
  bedrooms,
  bathrooms,
  building_sqft,
  living_sqft,
  lot_sqft,
  current_occupancy_status,
  current_lifecycle_stage,
  data_confidence_score
)
VALUES (
  '51000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '11000000-0000-4000-8000-000000000001',
  '50000000-0000-4000-8000-000000000001',
  '123 SAMPLE ST NEW ORLEANS LA 70116',
  '123',
  'Sample',
  'New Orleans',
  'LA',
  '70116',
  29.9511000,
  -90.0715000,
  ST_SetSRID(ST_MakePoint(-90.0715, 29.9511), 4326)::geography,
  ST_SetSRID(ST_MakePoint(-90.0715, 29.9511), 4326),
  'single_family',
  1948,
  3,
  2,
  1650,
  1500,
  4356,
  'likely_vacant',
  'qualified',
  0.8800
)
ON CONFLICT (property_id) DO UPDATE
SET normalized_address = EXCLUDED.normalized_address,
    current_occupancy_status = EXCLUDED.current_occupancy_status,
    current_lifecycle_stage = EXCLUDED.current_lifecycle_stage,
    data_confidence_score = EXCLUDED.data_confidence_score,
    updated_at = now();

INSERT INTO property_addresses (
  address_id,
  property_id,
  address_type,
  raw_address,
  normalized_address,
  street_number,
  street_name,
  street_suffix,
  city,
  state_code,
  postal_code,
  geocode_confidence,
  data_source_id,
  effective_from,
  is_current
)
VALUES (
  '52000000-0000-4000-8000-000000000001',
  '51000000-0000-4000-8000-000000000001',
  'site',
  '123 Sample St, New Orleans, LA 70116',
  '123 SAMPLE ST NEW ORLEANS LA 70116',
  '123',
  'Sample',
  'St',
  'New Orleans',
  'LA',
  '70116',
  0.9400,
  '13000000-0000-4000-8000-000000000001',
  DATE '2024-01-01',
  true
)
ON CONFLICT (address_id) DO UPDATE
SET raw_address = EXCLUDED.raw_address,
    normalized_address = EXCLUDED.normalized_address,
    geocode_confidence = EXCLUDED.geocode_confidence;

UPDATE properties
SET canonical_address_id = '52000000-0000-4000-8000-000000000001'
WHERE property_id = '51000000-0000-4000-8000-000000000001';

INSERT INTO property_physical_history (physical_history_id, property_id, data_source_id, effective_date, property_type, bedrooms, bathrooms, building_sqft, living_sqft, lot_sqft, year_built, condition_grade, raw_attributes, confidence_score)
VALUES ('53000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', DATE '2026-07-01', 'single_family', 3, 2, 1650, 1500, 4356, 1948, 'C-', '{"source":"assessor_sample","needs_review":true}'::jsonb, 0.8700)
ON CONFLICT (physical_history_id) DO UPDATE SET raw_attributes = EXCLUDED.raw_attributes;

INSERT INTO owners (owner_id, normalized_name, display_name, owner_type, state_of_residence, country, is_absentee_owner, is_corporate_owner, is_trust, is_estate, portfolio_property_count, confidence_score)
VALUES ('60000000-0000-4000-8000-000000000001', 'SAMPLE FAMILY TRUST', 'Sample Family Trust', 'trust', 'TX', 'US', true, false, true, false, 1, 0.8200)
ON CONFLICT (owner_id) DO UPDATE
SET normalized_name = EXCLUDED.normalized_name,
    display_name = EXCLUDED.display_name,
    is_absentee_owner = EXCLUDED.is_absentee_owner,
    updated_at = now();

INSERT INTO owner_addresses (owner_address_id, owner_id, raw_address, normalized_address, city, state_code, postal_code, country, data_source_id)
VALUES ('61000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', '456 Owner Way, Houston, TX 77002', '456 OWNER WAY HOUSTON TX 77002', 'Houston', 'TX', '77002', 'US', '13000000-0000-4000-8000-000000000001')
ON CONFLICT (owner_address_id) DO UPDATE SET normalized_address = EXCLUDED.normalized_address;

UPDATE owners
SET mailing_address_id = '61000000-0000-4000-8000-000000000001'
WHERE owner_id = '60000000-0000-4000-8000-000000000001';

UPDATE properties
SET current_owner_id = '60000000-0000-4000-8000-000000000001'
WHERE property_id = '51000000-0000-4000-8000-000000000001';

INSERT INTO ownership_history (ownership_history_id, property_id, new_owner_id, transfer_date, recording_date, sale_price, deed_type, document_number, arms_length_flag, foreclosure_related_flag, data_source_id, confidence_score)
VALUES ('62000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', DATE '2017-04-12', DATE '2017-04-18', 112000.00, 'warranty_deed', 'ORL-2017-0001', true, false, '13000000-0000-4000-8000-000000000001', 0.9000)
ON CONFLICT (ownership_history_id) DO UPDATE SET sale_price = EXCLUDED.sale_price;

INSERT INTO mls_listings (mls_listing_id, property_id, listing_source_id, mls_number, listing_status, property_type, list_price, original_list_price, listing_date, days_on_market, cumulative_days_on_market, listing_remarks, private_remarks_allowed, data_source_id, raw_listing_payload)
VALUES ('70000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'MLS-SAMPLE-001', 'active', 'single_family', 178000.00, 195000.00, DATE '2026-07-15', 9, 42, 'Investor special with deferred maintenance. Licensed sample fixture.', false, '13000000-0000-4000-8000-000000000003', '{"fixture":true}'::jsonb)
ON CONFLICT (mls_listing_id) DO UPDATE
SET listing_status = EXCLUDED.listing_status,
    list_price = EXCLUDED.list_price,
    days_on_market = EXCLUDED.days_on_market,
    updated_at = now();

INSERT INTO mls_price_history (price_history_id, mls_listing_id, property_id, change_date, previous_price, new_price, price_change_amount, price_change_pct, event_type)
VALUES ('71000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', TIMESTAMPTZ '2026-07-20T12:00:00Z', 195000.00, 178000.00, -17000.00, -8.7179, 'price_drop')
ON CONFLICT (price_history_id) DO UPDATE SET new_price = EXCLUDED.new_price;

INSERT INTO listing_status_history (listing_status_history_id, mls_listing_id, property_id, previous_status, new_status, status_changed_at)
VALUES ('72000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', 'coming_soon', 'active', TIMESTAMPTZ '2026-07-15T14:00:00Z')
ON CONFLICT (listing_status_history_id) DO UPDATE SET new_status = EXCLUDED.new_status;

INSERT INTO property_sales (sale_id, property_id, state_id, county_id, postal_code, property_type, building_sqft, bedrooms, bathrooms, geom, sale_date, recording_date, sale_price, price_per_sqft, buyer_owner_id, deed_type, arms_length_flag, distressed_sale_flag, foreclosure_related_flag, document_number, data_source_id, raw_payload)
VALUES ('73000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', '70116', 'single_family', 1650, 3, 2, ST_SetSRID(ST_MakePoint(-90.0715, 29.9511), 4326), DATE '2017-04-12', DATE '2017-04-18', 112000.00, 67.88, '60000000-0000-4000-8000-000000000001', 'warranty_deed', true, false, false, 'ORL-2017-0001', '13000000-0000-4000-8000-000000000001', '{"fixture":true}'::jsonb)
ON CONFLICT (sale_id) DO UPDATE SET sale_price = EXCLUDED.sale_price;

INSERT INTO ml_feature_snapshots (feature_snapshot_id, property_id, feature_set_name, feature_set_version, features, feature_hash)
VALUES ('80000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', 'investment_scoring', '2026.07', '{"dom":42,"price_drop_pct":8.7,"absentee_owner":true,"estimated_repairs":52000,"flood_zone":"AE"}'::jsonb, 'seed-feature-hash-001')
ON CONFLICT (feature_snapshot_id) DO UPDATE SET features = EXCLUDED.features;

INSERT INTO valuations (valuation_id, property_id, valuation_type, model_version_id, estimated_value, low_value, high_value, confidence_score, valuation_date, explanation, feature_snapshot_id)
VALUES ('81000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', 'arv', '41000000-0000-4000-8000-000000000001', 286000.00, 260000.00, 315000.00, 0.7600, DATE '2026-07-24', '{"top_factors":["nearby_renovated_sales","location","condition_discount"]}'::jsonb, '80000000-0000-4000-8000-000000000001')
ON CONFLICT (valuation_id) DO UPDATE SET estimated_value = EXCLUDED.estimated_value;

INSERT INTO ml_predictions (prediction_id, property_id, model_version_id, feature_snapshot_id, prediction_type, prediction_value_numeric, confidence_score, prediction_interval_low, prediction_interval_high, explanation)
VALUES ('82000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001', 'arv', 286000.00, 0.7600, 260000.00, 315000.00, '{"model":"seed_arv_baseline"}'::jsonb)
ON CONFLICT (prediction_id) DO UPDATE SET prediction_value_numeric = EXCLUDED.prediction_value_numeric;

INSERT INTO property_scores (property_score_id, property_id, tenant_id, model_version_id, score_profile_id, unified_score, undervaluation_score, distress_score, equity_score, market_momentum_score, liquidity_score, repair_risk_score, legal_risk_score, environmental_risk_score, climate_risk_score, data_confidence_score, urgency_score, acquisition_feasibility_score, explanation)
VALUES ('83000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', NULL, '41000000-0000-4000-8000-000000000002', NULL, 84.250, 88.000, 72.000, 79.000, 68.000, 74.000, 61.000, 35.000, 42.000, 58.000, 82.000, 81.000, 76.000, '{"reason_codes":["price_drop","absentee_owner","arv_spread"],"review_required":true}'::jsonb)
ON CONFLICT (property_score_id) DO UPDATE SET unified_score = EXCLUDED.unified_score;

INSERT INTO risk_assessments (risk_assessment_id, property_id, model_version_id, overall_risk_score, market_risk_score, valuation_risk_score, repair_risk_score, title_risk_score, legal_risk_score, environmental_risk_score, climate_risk_score, insurance_risk_score, liquidity_risk_score, data_quality_risk_score, explanation)
VALUES ('84000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000002', 57.000, 42.000, 50.000, 65.000, 38.000, 31.000, 44.000, 61.000, 70.000, 46.000, 18.000, '{"primary_risks":["insurance","repair_scope","flood_exposure"]}'::jsonb)
ON CONFLICT (risk_assessment_id) DO UPDATE SET overall_risk_score = EXCLUDED.overall_risk_score;

INSERT INTO risk_factors (risk_factor_id, risk_assessment_id, property_id, risk_category, risk_factor, severity, confidence_score, evidence, mitigation_recommendation)
VALUES ('85000000-0000-4000-8000-000000000001', '84000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', 'climate', 'Flood zone exposure requires quote before offer', 'medium', 0.8100, '{"flood_zone":"AE"}'::jsonb, 'Request flood insurance quote and elevation certificate.')
ON CONFLICT (risk_factor_id) DO UPDATE SET evidence = EXCLUDED.evidence;

INSERT INTO leads (lead_id, tenant_id, property_id, assigned_to_user_id, lead_status, priority, current_score, source_reason, last_reviewed_at)
VALUES ('90000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', 'qualified', 'high', 84.250, 'Seed fixture: price drop, absentee owner, ARV spread', now())
ON CONFLICT (tenant_id, property_id) DO UPDATE
SET assigned_to_user_id = EXCLUDED.assigned_to_user_id,
    lead_status = EXCLUDED.lead_status,
    priority = EXCLUDED.priority,
    current_score = EXCLUDED.current_score,
    source_reason = EXCLUDED.source_reason,
    updated_at = now();

INSERT INTO property_images (image_id, property_id, data_source_id, image_type, image_uri, thumbnail_uri, source_url, captured_at, latitude, longitude, geom, width_px, height_px, file_size_bytes, content_hash, license_type, usage_restrictions, image_quality_score, metadata)
VALUES ('91000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000003', 'listing_exterior', 's3://eagleeye-fixtures/images/123-sample-st-exterior.jpg', 's3://eagleeye-fixtures/images/123-sample-st-exterior-thumb.jpg', 'https://example.invalid/listing/MLS-SAMPLE-001', TIMESTAMPTZ '2026-07-15T14:10:00Z', 29.9511000, -90.0715000, ST_SetSRID(ST_MakePoint(-90.0715, 29.9511), 4326), 1600, 1200, 340000, 'seed-image-hash-001', 'licensed_internal_use_only', '{"redistribution":false}'::jsonb, 0.8200, '{"fixture":true,"view":"front_exterior"}'::jsonb)
ON CONFLICT (image_id) DO UPDATE SET image_quality_score = EXCLUDED.image_quality_score;

INSERT INTO vision_findings (vision_finding_id, image_id, property_id, model_version_id, finding_type, severity, confidence_score, bounding_box, explanation)
VALUES ('92000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000003', 'roof_wear', 'medium', 0.7300, '{"x":0.15,"y":0.08,"w":0.62,"h":0.22}'::jsonb, 'Visible roof discoloration and edge wear in seed exterior image.')
ON CONFLICT (vision_finding_id) DO UPDATE SET confidence_score = EXCLUDED.confidence_score;
