BEGIN;

REVOKE SELECT ON
  canonical_property_source_links,
  entity_resolution_reviews
FROM eagleeye_ingestion;

COMMIT;
