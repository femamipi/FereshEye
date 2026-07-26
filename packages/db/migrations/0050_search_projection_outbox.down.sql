DROP TRIGGER IF EXISTS rent_estimates_search_projection ON rent_estimates;
DROP TRIGGER IF EXISTS valuations_search_projection ON valuations;
DROP TRIGGER IF EXISTS risk_assessments_search_projection ON risk_assessments;
DROP TRIGGER IF EXISTS property_scores_search_projection ON property_scores;
DROP TRIGGER IF EXISTS properties_search_projection ON properties;

DROP FUNCTION IF EXISTS fail_property_search_projection(uuid, bigint, text, text);
DROP FUNCTION IF EXISTS complete_property_search_projection(uuid, bigint, text);
DROP FUNCTION IF EXISTS claim_property_search_projections(text, integer, integer);
DROP FUNCTION IF EXISTS enqueue_property_search_projection_trigger();
DROP FUNCTION IF EXISTS enqueue_property_search_projection(uuid);
DROP TABLE IF EXISTS property_search_outbox;
DROP ROLE IF EXISTS eagleeye_search_indexer;
