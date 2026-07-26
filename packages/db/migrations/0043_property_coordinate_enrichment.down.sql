BEGIN;

REVOKE EXECUTE ON FUNCTION enrich_property_coordinates_batch(jsonb) FROM eagleeye_ingestion;
DROP FUNCTION enrich_property_coordinates_batch(jsonb);

COMMIT;
