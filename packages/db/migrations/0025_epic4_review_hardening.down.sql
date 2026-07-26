GRANT SELECT ON TABLE
  parcels,
  property_addresses,
  property_physical_history,
  owners,
  owner_addresses,
  listing_sources,
  mls_listings,
  property_sales,
  rental_listings,
  auction_events,
  auction_status_history,
  foreclosure_events,
  legal_events,
  code_violations,
  probate_cases,
  bankruptcy_cases,
  property_images,
  property_documents
TO eagleeye_runtime;

DROP MATERIALIZED VIEW current_property_snapshot;

CREATE MATERIALIZED VIEW current_property_snapshot AS
SELECT
  p.property_id,
  p.normalized_address,
  p.state_code,
  c.county_name,
  p.city,
  p.postal_code,
  p.property_type,
  p.bedrooms,
  p.bathrooms,
  p.building_sqft,
  p.lot_sqft,
  p.geom,
  p.geog,
  p.current_owner_id,
  p.current_lifecycle_stage,
  p.data_confidence_score,
  p.updated_at AS property_updated_at,
  latest_score.unified_score AS latest_unified_score,
  latest_risk.overall_risk_score AS latest_risk_score,
  latest_market.estimated_value AS latest_market_value,
  latest_arv.estimated_value AS latest_arv,
  latest_rent.monthly_rent_estimate AS latest_rent_estimate
FROM properties p
JOIN counties c ON c.county_id = p.county_id
LEFT JOIN LATERAL (
  SELECT unified_score FROM property_scores ps
  WHERE ps.property_id = p.property_id
  ORDER BY ps.scored_at DESC LIMIT 1
) latest_score ON true
LEFT JOIN LATERAL (
  SELECT overall_risk_score FROM risk_assessments ra
  WHERE ra.property_id = p.property_id
  ORDER BY ra.assessed_at DESC LIMIT 1
) latest_risk ON true
LEFT JOIN LATERAL (
  SELECT estimated_value FROM valuations v
  WHERE v.property_id = p.property_id AND v.valuation_type = 'market_value'
  ORDER BY v.valuation_date DESC LIMIT 1
) latest_market ON true
LEFT JOIN LATERAL (
  SELECT estimated_value FROM valuations v
  WHERE v.property_id = p.property_id AND v.valuation_type = 'arv'
  ORDER BY v.valuation_date DESC LIMIT 1
) latest_arv ON true
LEFT JOIN LATERAL (
  SELECT monthly_rent_estimate FROM rent_estimates re
  WHERE re.property_id = p.property_id
  ORDER BY re.estimate_date DESC LIMIT 1
) latest_rent ON true;

CREATE UNIQUE INDEX idx_current_property_snapshot_property
  ON current_property_snapshot(property_id);
CREATE INDEX idx_current_property_snapshot_geom
  ON current_property_snapshot USING gist(geom);
CREATE INDEX idx_current_property_snapshot_geog
  ON current_property_snapshot USING gist(geog);
CREATE INDEX idx_current_property_snapshot_score
  ON current_property_snapshot(latest_unified_score DESC);
CREATE INDEX idx_current_property_snapshot_risk
  ON current_property_snapshot(latest_risk_score);
CREATE INDEX idx_current_property_snapshot_county_type
  ON current_property_snapshot(state_code, county_name, property_type);

DROP POLICY IF EXISTS property_documents_select ON property_documents;
CREATE POLICY property_documents_select ON property_documents
  FOR SELECT
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id());

DROP POLICY IF EXISTS property_images_select ON property_images;
CREATE POLICY property_images_select ON property_images
  FOR SELECT
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id());

DROP POLICY IF EXISTS properties_update ON properties;
DROP POLICY IF EXISTS properties_insert ON properties;
DROP POLICY IF EXISTS properties_select ON properties;
ALTER TABLE properties NO FORCE ROW LEVEL SECURITY;
ALTER TABLE properties DISABLE ROW LEVEL SECURITY;

ALTER TABLE properties
  DROP CONSTRAINT fk_properties_parcel_county;
ALTER TABLE parcels
  DROP CONSTRAINT uq_parcels_id_county;

ALTER TABLE property_images
  DROP CONSTRAINT chk_property_images_longitude,
  DROP CONSTRAINT chk_property_images_latitude,
  DROP CONSTRAINT chk_property_images_coordinate_pair;

ALTER TABLE properties
  DROP CONSTRAINT chk_properties_longitude,
  DROP CONSTRAINT chk_properties_latitude,
  DROP CONSTRAINT chk_properties_coordinate_pair;

DROP INDEX idx_risk_factors_assessment_date;
DROP INDEX idx_properties_current_owner;
DROP INDEX idx_properties_steward;
ALTER TABLE properties DROP COLUMN steward_tenant_id;

REVOKE EXECUTE ON FUNCTION app_can_access_data_source(uuid) FROM eagleeye_runtime;
DROP FUNCTION app_can_access_data_source(uuid);
DROP TABLE tenant_data_source_entitlements;
