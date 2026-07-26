ALTER TABLE properties
  ADD COLUMN record_status text NOT NULL DEFAULT 'active'
    CHECK (record_status IN ('active', 'archived')),
  ADD COLUMN archived_at timestamptz,
  ADD CONSTRAINT chk_properties_archive_state
    CHECK (
      (record_status = 'active' AND archived_at IS NULL)
      OR (record_status = 'archived' AND archived_at IS NOT NULL)
    );

CREATE INDEX idx_properties_record_status ON properties(record_status, updated_at DESC);

ALTER TABLE property_images
  ADD COLUMN tenant_id uuid REFERENCES tenants(tenant_id);

ALTER TABLE property_documents
  ADD COLUMN tenant_id uuid REFERENCES tenants(tenant_id);

ALTER TABLE risk_assessments
  ADD COLUMN tenant_id uuid REFERENCES tenants(tenant_id);

CREATE INDEX idx_property_images_tenant_property
  ON property_images(tenant_id, property_id, created_at DESC);
CREATE INDEX idx_property_documents_tenant_property
  ON property_documents(tenant_id, property_id, created_at DESC);
CREATE INDEX idx_risk_assessments_tenant_property
  ON risk_assessments(tenant_id, property_id, assessed_at DESC);

ALTER TABLE property_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_factors ENABLE ROW LEVEL SECURITY;

ALTER TABLE property_images FORCE ROW LEVEL SECURITY;
ALTER TABLE property_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE risk_assessments FORCE ROW LEVEL SECURITY;
ALTER TABLE risk_factors FORCE ROW LEVEL SECURITY;

CREATE POLICY property_images_select ON property_images
  FOR SELECT
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id());
CREATE POLICY property_images_insert ON property_images
  FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY property_images_update ON property_images
  FOR UPDATE
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY property_images_delete ON property_images
  FOR DELETE
  USING (tenant_id = app_current_tenant_id());

CREATE POLICY property_documents_select ON property_documents
  FOR SELECT
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id());
CREATE POLICY property_documents_insert ON property_documents
  FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY property_documents_update ON property_documents
  FOR UPDATE
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY property_documents_delete ON property_documents
  FOR DELETE
  USING (tenant_id = app_current_tenant_id());

CREATE POLICY risk_assessments_select ON risk_assessments
  FOR SELECT
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id());
CREATE POLICY risk_assessments_insert ON risk_assessments
  FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY risk_assessments_update ON risk_assessments
  FOR UPDATE
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY risk_assessments_delete ON risk_assessments
  FOR DELETE
  USING (tenant_id = app_current_tenant_id());

CREATE POLICY risk_factors_select ON risk_factors
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM risk_assessments assessment
      WHERE assessment.risk_assessment_id = risk_factors.risk_assessment_id
        AND (assessment.tenant_id IS NULL OR assessment.tenant_id = app_current_tenant_id())
    )
  );
CREATE POLICY risk_factors_insert ON risk_factors
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM risk_assessments assessment
      WHERE assessment.risk_assessment_id = risk_factors.risk_assessment_id
        AND assessment.tenant_id = app_current_tenant_id()
    )
  );
CREATE POLICY risk_factors_update ON risk_factors
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1
      FROM risk_assessments assessment
      WHERE assessment.risk_assessment_id = risk_factors.risk_assessment_id
        AND assessment.tenant_id = app_current_tenant_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM risk_assessments assessment
      WHERE assessment.risk_assessment_id = risk_factors.risk_assessment_id
        AND assessment.tenant_id = app_current_tenant_id()
    )
  );
CREATE POLICY risk_factors_delete ON risk_factors
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1
      FROM risk_assessments assessment
      WHERE assessment.risk_assessment_id = risk_factors.risk_assessment_id
        AND assessment.tenant_id = app_current_tenant_id()
    )
  );

GRANT SELECT ON TABLE
  states,
  counties,
  parcels,
  properties,
  property_addresses,
  property_physical_history,
  owners,
  owner_addresses,
  ownership_history,
  listing_sources,
  mls_listings,
  mls_price_history,
  listing_status_history,
  property_sales,
  rental_listings,
  tax_assessments,
  tax_bills,
  tax_delinquency_events,
  auction_events,
  auction_status_history,
  foreclosure_events,
  legal_events,
  code_violations,
  probate_cases,
  property_probate_links,
  bankruptcy_cases,
  property_bankruptcy_links,
  vacancy_indicators,
  property_images,
  property_documents,
  valuations,
  risk_assessments,
  risk_factors
TO eagleeye_runtime;

GRANT INSERT, UPDATE ON TABLE properties TO eagleeye_runtime;
GRANT INSERT, UPDATE, DELETE ON TABLE property_images, property_documents, risk_assessments, risk_factors
TO eagleeye_runtime;
