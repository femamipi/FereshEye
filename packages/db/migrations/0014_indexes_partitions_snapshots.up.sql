
-- High-volume partition and search snapshot support.
CREATE TABLE raw_source_records_default PARTITION OF raw_source_records DEFAULT;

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
  SELECT unified_score
  FROM property_scores ps
  WHERE ps.property_id = p.property_id
  ORDER BY ps.scored_at DESC
  LIMIT 1
) latest_score ON true
LEFT JOIN LATERAL (
  SELECT overall_risk_score
  FROM risk_assessments ra
  WHERE ra.property_id = p.property_id
  ORDER BY ra.assessed_at DESC
  LIMIT 1
) latest_risk ON true
LEFT JOIN LATERAL (
  SELECT estimated_value
  FROM valuations v
  WHERE v.property_id = p.property_id AND v.valuation_type = 'market_value'
  ORDER BY v.valuation_date DESC
  LIMIT 1
) latest_market ON true
LEFT JOIN LATERAL (
  SELECT estimated_value
  FROM valuations v
  WHERE v.property_id = p.property_id AND v.valuation_type = 'arv'
  ORDER BY v.valuation_date DESC
  LIMIT 1
) latest_arv ON true
LEFT JOIN LATERAL (
  SELECT monthly_rent_estimate
  FROM rent_estimates re
  WHERE re.property_id = p.property_id
  ORDER BY re.estimate_date DESC
  LIMIT 1
) latest_rent ON true
WITH NO DATA;

CREATE UNIQUE INDEX idx_current_property_snapshot_property ON current_property_snapshot(property_id);
CREATE INDEX idx_current_property_snapshot_geom ON current_property_snapshot USING gist(geom);
CREATE INDEX idx_current_property_snapshot_geog ON current_property_snapshot USING gist(geog);
CREATE INDEX idx_current_property_snapshot_score ON current_property_snapshot(latest_unified_score DESC);
CREATE INDEX idx_current_property_snapshot_risk ON current_property_snapshot(latest_risk_score);
CREATE INDEX idx_current_property_snapshot_county_type ON current_property_snapshot(state_code, county_name, property_type);

CREATE INDEX idx_properties_active_pipeline ON properties(current_lifecycle_stage, updated_at DESC)
  WHERE current_lifecycle_stage IN ('qualified_lead','underwriting','due_diligence','offer_submitted');
CREATE INDEX idx_leads_active_priority ON leads(tenant_id, current_score DESC)
  WHERE lead_status IN ('new','qualified','under_review');
CREATE INDEX idx_property_scores_explanation ON property_scores USING gin(explanation jsonb_path_ops);
CREATE INDEX idx_risk_assessments_explanation ON risk_assessments USING gin(explanation jsonb_path_ops);
CREATE INDEX idx_ml_predictions_explanation ON ml_predictions USING gin(explanation jsonb_path_ops);
