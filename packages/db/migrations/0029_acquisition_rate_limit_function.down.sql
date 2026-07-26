BEGIN;

REVOKE EXECUTE ON FUNCTION reserve_source_acquisition_rate_slot(uuid) FROM eagleeye_ingestion;
DROP FUNCTION reserve_source_acquisition_rate_slot(uuid);

GRANT SELECT, INSERT ON TABLE source_acquisition_rate_limits TO eagleeye_ingestion;
GRANT UPDATE (next_request_at, updated_at)
  ON source_acquisition_rate_limits TO eagleeye_ingestion;

COMMIT;
