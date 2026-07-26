BEGIN;

GRANT SELECT ON
  canonical_property_source_links,
  entity_resolution_reviews
TO eagleeye_ingestion;

COMMIT;
