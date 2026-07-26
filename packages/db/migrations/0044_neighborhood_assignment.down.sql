BEGIN;

REVOKE EXECUTE ON FUNCTION assign_property_neighborhoods_batch(jsonb) FROM eagleeye_ingestion;
DROP FUNCTION assign_property_neighborhoods_batch(jsonb);

COMMIT;
