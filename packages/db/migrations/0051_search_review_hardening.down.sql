DROP TRIGGER IF EXISTS risk_assessments_search_projection_delete ON risk_assessments;
DROP TRIGGER IF EXISTS risk_assessments_search_projection_upsert ON risk_assessments;
DROP TRIGGER IF EXISTS property_scores_search_projection_delete ON property_scores;
DROP TRIGGER IF EXISTS property_scores_search_projection_upsert ON property_scores;
DROP TRIGGER IF EXISTS properties_search_projection_delete ON properties;
DROP TRIGGER IF EXISTS properties_search_projection ON properties;

CREATE TRIGGER properties_search_projection
AFTER INSERT OR UPDATE OF normalized_address, state_code, county_id, city, postal_code,
  property_type, bedrooms, bathrooms, building_sqft, lot_sqft, geom, current_lifecycle_stage,
  data_confidence_score, record_status
ON properties
FOR EACH ROW EXECUTE FUNCTION enqueue_property_search_projection_trigger();

CREATE TRIGGER property_scores_search_projection
AFTER INSERT OR UPDATE OR DELETE ON property_scores
FOR EACH ROW EXECUTE FUNCTION enqueue_property_search_projection_trigger();

CREATE TRIGGER risk_assessments_search_projection
AFTER INSERT OR UPDATE OR DELETE ON risk_assessments
FOR EACH ROW EXECUTE FUNCTION enqueue_property_search_projection_trigger();

GRANT EXECUTE ON FUNCTION enqueue_property_search_projection_trigger() TO PUBLIC;

DROP FUNCTION IF EXISTS enqueue_property_search_reindex(uuid, integer);
DROP ROLE IF EXISTS eagleeye_search_operator;
