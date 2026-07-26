BEGIN;

REVOKE EXECUTE ON FUNCTION
  find_property_resolution_candidates_batch(jsonb, integer),
  persist_normalized_property_records(jsonb),
  mark_raw_records_normalization_failed(jsonb)
FROM eagleeye_ingestion;

DROP FUNCTION mark_raw_records_normalization_failed(jsonb);
DROP FUNCTION persist_normalized_property_records(jsonb);
DROP FUNCTION find_property_resolution_candidates_batch(jsonb, integer);

-- Canonical history and lineage hardening are intentionally retained on downgrade.
-- Removing them would discard provenance and reintroduce duplicate-property races.

COMMIT;
