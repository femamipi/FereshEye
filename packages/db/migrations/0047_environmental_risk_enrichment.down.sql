BEGIN;

REVOKE EXECUTE ON FUNCTION enrich_property_environmental_risks_batch(jsonb, date)
  FROM eagleeye_ingestion;
DROP FUNCTION enrich_property_environmental_risks_batch(jsonb, date);
DROP INDEX uq_property_environmental_risk_site_type;

COMMIT;
