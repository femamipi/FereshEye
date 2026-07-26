CREATE TABLE tenant_data_source_entitlements (
  tenant_data_source_entitlement_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id) ON DELETE CASCADE,
  entitlement_status text NOT NULL
    CHECK (entitlement_status IN ('active', 'suspended', 'expired', 'revoked')),
  allowed_uses text[] NOT NULL DEFAULT ARRAY['internal_analysis']::text[],
  valid_from timestamptz,
  valid_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, data_source_id),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
);

CREATE INDEX idx_tenant_source_entitlements_active
  ON tenant_data_source_entitlements(tenant_id, data_source_id)
  WHERE entitlement_status = 'active';

CREATE OR REPLACE FUNCTION app_can_access_data_source(requested_data_source_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT requested_data_source_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM data_sources source
      WHERE source.data_source_id = requested_data_source_id
        AND source.status = 'active'
        AND source.commercial_use_allowed
        AND (
          source.license_type LIKE 'public_record%'
          OR EXISTS (
            SELECT 1
            FROM tenant_data_source_entitlements entitlement
            WHERE entitlement.tenant_id = app_current_tenant_id()
              AND entitlement.data_source_id = source.data_source_id
              AND entitlement.entitlement_status = 'active'
              AND (entitlement.valid_from IS NULL OR entitlement.valid_from <= now())
              AND (entitlement.valid_until IS NULL OR entitlement.valid_until > now())
              AND 'internal_analysis' = ANY(entitlement.allowed_uses)
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION app_can_access_data_source(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_can_access_data_source(uuid) TO eagleeye_runtime;

ALTER TABLE properties
  ADD COLUMN steward_tenant_id uuid REFERENCES tenants(tenant_id);

CREATE INDEX idx_properties_steward
  ON properties(steward_tenant_id, updated_at DESC)
  WHERE steward_tenant_id IS NOT NULL;
CREATE INDEX idx_properties_current_owner
  ON properties(current_owner_id, property_id)
  INCLUDE (record_status);
CREATE INDEX idx_risk_factors_assessment_date
  ON risk_factors(risk_assessment_id, created_at, risk_factor_id);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM properties
    WHERE (latitude IS NULL) <> (longitude IS NULL)
       OR latitude NOT BETWEEN -90 AND 90
       OR longitude NOT BETWEEN -180 AND 180
  ) THEN
    RAISE EXCEPTION 'Cannot enforce property coordinate integrity: invalid coordinates exist';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM property_images
    WHERE (latitude IS NULL) <> (longitude IS NULL)
       OR latitude NOT BETWEEN -90 AND 90
       OR longitude NOT BETWEEN -180 AND 180
  ) THEN
    RAISE EXCEPTION 'Cannot enforce image coordinate integrity: invalid coordinates exist';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM properties property
    JOIN parcels parcel ON parcel.parcel_id = property.parcel_id
    WHERE parcel.county_id <> property.county_id
  ) THEN
    RAISE EXCEPTION 'Cannot enforce property parcel integrity: cross-county references exist';
  END IF;
END;
$$;

ALTER TABLE properties
  ADD CONSTRAINT chk_properties_coordinate_pair
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
  ADD CONSTRAINT chk_properties_latitude
    CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT chk_properties_longitude
    CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);

ALTER TABLE property_images
  ADD CONSTRAINT chk_property_images_coordinate_pair
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
  ADD CONSTRAINT chk_property_images_latitude
    CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT chk_property_images_longitude
    CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);

ALTER TABLE parcels
  ADD CONSTRAINT uq_parcels_id_county UNIQUE (parcel_id, county_id);
ALTER TABLE properties
  ADD CONSTRAINT fk_properties_parcel_county
    FOREIGN KEY (parcel_id, county_id)
    REFERENCES parcels(parcel_id, county_id);

ALTER TABLE properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE properties FORCE ROW LEVEL SECURITY;

CREATE POLICY properties_select ON properties
  FOR SELECT USING (true);
CREATE POLICY properties_insert ON properties
  FOR INSERT
  WITH CHECK (steward_tenant_id = app_current_tenant_id());
CREATE POLICY properties_update ON properties
  FOR UPDATE
  USING (steward_tenant_id = app_current_tenant_id())
  WITH CHECK (steward_tenant_id = app_current_tenant_id());

DROP POLICY property_images_select ON property_images;
CREATE POLICY property_images_select ON property_images
  FOR SELECT
  USING (
    tenant_id = app_current_tenant_id()
    OR (tenant_id IS NULL AND app_can_access_data_source(data_source_id))
  );

DROP POLICY property_documents_select ON property_documents;
CREATE POLICY property_documents_select ON property_documents
  FOR SELECT
  USING (
    tenant_id = app_current_tenant_id()
    OR (tenant_id IS NULL AND app_can_access_data_source(data_source_id))
  );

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
  p.record_status,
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
    AND ps.tenant_id IS NULL
  ORDER BY ps.scored_at DESC, ps.property_score_id DESC
  LIMIT 1
) latest_score ON true
LEFT JOIN LATERAL (
  SELECT overall_risk_score
  FROM risk_assessments ra
  WHERE ra.property_id = p.property_id
    AND ra.tenant_id IS NULL
  ORDER BY ra.assessed_at DESC, ra.risk_assessment_id DESC
  LIMIT 1
) latest_risk ON true
LEFT JOIN LATERAL (
  SELECT estimated_value
  FROM valuations v
  WHERE v.property_id = p.property_id AND v.valuation_type = 'market_value'
  ORDER BY v.valuation_date DESC, v.valuation_id DESC
  LIMIT 1
) latest_market ON true
LEFT JOIN LATERAL (
  SELECT estimated_value
  FROM valuations v
  WHERE v.property_id = p.property_id AND v.valuation_type = 'arv'
  ORDER BY v.valuation_date DESC, v.valuation_id DESC
  LIMIT 1
) latest_arv ON true
LEFT JOIN LATERAL (
  SELECT monthly_rent_estimate
  FROM rent_estimates re
  WHERE re.property_id = p.property_id
  ORDER BY re.estimate_date DESC, re.rent_estimate_id DESC
  LIMIT 1
) latest_rent ON true
WHERE p.record_status = 'active';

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

INSERT INTO property_snapshot_refreshes (
  refresh_started_at,
  refresh_completed_at,
  refresh_mode,
  status,
  refreshed_row_count
)
SELECT now(), now(), 'initial', 'succeeded', count(*)
FROM current_property_snapshot;

REVOKE SELECT ON TABLE
  parcels,
  property_addresses,
  property_physical_history,
  owner_addresses,
  listing_sources,
  property_sales,
  rental_listings,
  auction_status_history
FROM eagleeye_runtime;

REVOKE SELECT ON TABLE
  owners,
  mls_listings,
  auction_events,
  foreclosure_events,
  legal_events,
  code_violations,
  probate_cases,
  bankruptcy_cases,
  property_images,
  property_documents
FROM eagleeye_runtime;

GRANT SELECT (
  owner_id, normalized_name, display_name, owner_type, state_of_residence,
  is_absentee_owner, is_corporate_owner, is_trust, is_estate,
  portfolio_property_count, confidence_score
) ON owners TO eagleeye_runtime;

GRANT SELECT (
  mls_listing_id, property_id, mls_number, listing_status, property_type,
  list_price, original_list_price, close_price, listing_date, pending_date,
  close_date, expiration_date, days_on_market, cumulative_days_on_market,
  brokerage_name, source_url, data_source_id, created_at, updated_at
) ON mls_listings TO eagleeye_runtime;

GRANT SELECT (
  auction_event_id, property_id, auction_type, auction_status, auction_date,
  opening_bid, reserve_price, final_bid, location, case_number, source_url,
  auction_source_id
) ON auction_events TO eagleeye_runtime;

GRANT SELECT (
  foreclosure_event_id, property_id, event_type, event_status, event_date,
  unpaid_balance, default_amount, auction_date, reinstatement_deadline,
  lender_name, trustee_name, case_number, source_url, data_source_id
) ON foreclosure_events TO eagleeye_runtime;

GRANT SELECT (
  legal_event_id, property_id, event_type, jurisdiction, filing_date,
  recording_date, case_number, document_number, event_status,
  confidence_score, data_source_id, created_at
) ON legal_events TO eagleeye_runtime;

GRANT SELECT (
  code_violation_id, property_id, jurisdiction, violation_number,
  violation_type, description, severity, status, opened_date, closed_date,
  fine_amount, lien_flag, data_source_id
) ON code_violations TO eagleeye_runtime;

GRANT SELECT (
  probate_case_id, county_id, case_number, case_type, filing_date,
  case_status, court_name, source_url, data_source_id
) ON probate_cases TO eagleeye_runtime;

GRANT SELECT (
  bankruptcy_case_id, court_district, case_number, chapter, filing_date,
  discharge_date, dismissal_date, case_status, data_source_id
) ON bankruptcy_cases TO eagleeye_runtime;

GRANT SELECT (
  image_id, tenant_id, property_id, data_source_id, uploaded_by_user_id,
  image_type, image_uri, thumbnail_uri, source_url, captured_at, uploaded_at,
  latitude, longitude, geom, width_px, height_px, file_size_bytes,
  content_hash, license_type, usage_restrictions, image_quality_score,
  metadata, created_at
) ON property_images TO eagleeye_runtime;

GRANT SELECT (
  document_id, tenant_id, property_id, deal_id, data_source_id,
  uploaded_by_user_id, document_type, title, file_uri, source_url,
  document_date, content_hash, license_type, metadata, created_at
) ON property_documents TO eagleeye_runtime;
