REVOKE SELECT ON TABLE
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
FROM eagleeye_runtime;

REVOKE INSERT, UPDATE ON TABLE properties FROM eagleeye_runtime;
REVOKE INSERT, UPDATE, DELETE ON TABLE
  property_images,
  property_documents,
  risk_assessments,
  risk_factors
FROM eagleeye_runtime;

DROP POLICY IF EXISTS risk_factors_delete ON risk_factors;
DROP POLICY IF EXISTS risk_factors_update ON risk_factors;
DROP POLICY IF EXISTS risk_factors_insert ON risk_factors;
DROP POLICY IF EXISTS risk_factors_select ON risk_factors;
DROP POLICY IF EXISTS risk_assessments_delete ON risk_assessments;
DROP POLICY IF EXISTS risk_assessments_update ON risk_assessments;
DROP POLICY IF EXISTS risk_assessments_insert ON risk_assessments;
DROP POLICY IF EXISTS risk_assessments_select ON risk_assessments;
DROP POLICY IF EXISTS property_documents_delete ON property_documents;
DROP POLICY IF EXISTS property_documents_update ON property_documents;
DROP POLICY IF EXISTS property_documents_insert ON property_documents;
DROP POLICY IF EXISTS property_documents_select ON property_documents;
DROP POLICY IF EXISTS property_images_delete ON property_images;
DROP POLICY IF EXISTS property_images_update ON property_images;
DROP POLICY IF EXISTS property_images_insert ON property_images;
DROP POLICY IF EXISTS property_images_select ON property_images;

ALTER TABLE risk_factors NO FORCE ROW LEVEL SECURITY;
ALTER TABLE risk_assessments NO FORCE ROW LEVEL SECURITY;
ALTER TABLE property_documents NO FORCE ROW LEVEL SECURITY;
ALTER TABLE property_images NO FORCE ROW LEVEL SECURITY;
ALTER TABLE risk_factors DISABLE ROW LEVEL SECURITY;
ALTER TABLE risk_assessments DISABLE ROW LEVEL SECURITY;
ALTER TABLE property_documents DISABLE ROW LEVEL SECURITY;
ALTER TABLE property_images DISABLE ROW LEVEL SECURITY;

DROP INDEX IF EXISTS idx_risk_assessments_tenant_property;
DROP INDEX IF EXISTS idx_property_documents_tenant_property;
DROP INDEX IF EXISTS idx_property_images_tenant_property;

ALTER TABLE risk_assessments DROP COLUMN tenant_id;
ALTER TABLE property_documents DROP COLUMN tenant_id;
ALTER TABLE property_images DROP COLUMN tenant_id;

DROP INDEX IF EXISTS idx_properties_record_status;
ALTER TABLE properties
  DROP CONSTRAINT chk_properties_archive_state,
  DROP COLUMN archived_at,
  DROP COLUMN record_status;
