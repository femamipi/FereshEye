BEGIN;

DROP FUNCTION IF EXISTS persist_normalized_property_record(jsonb, jsonb);
DROP FUNCTION IF EXISTS find_property_resolution_candidates(text, text, text, text, text, integer);

DROP TABLE IF EXISTS
  canonical_owner_source_links,
  entity_resolution_reviews,
  canonical_field_observations,
  canonical_property_source_links,
  normalization_runs,
  normalization_profiles;

COMMIT;
