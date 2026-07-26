DROP TRIGGER IF EXISTS properties_search_projection ON properties;
DROP TRIGGER IF EXISTS property_scores_search_projection ON property_scores;
DROP TRIGGER IF EXISTS risk_assessments_search_projection ON risk_assessments;

CREATE TRIGGER properties_search_projection
AFTER INSERT OR UPDATE OF normalized_address, state_code, county_id, city, postal_code,
  property_type, bedrooms, bathrooms, building_sqft, lot_sqft, geom, current_lifecycle_stage,
  data_confidence_score, record_status
ON properties
FOR EACH ROW EXECUTE FUNCTION enqueue_property_search_projection_trigger();

CREATE TRIGGER properties_search_projection_delete
AFTER DELETE ON properties
FOR EACH ROW EXECUTE FUNCTION enqueue_property_search_projection_trigger();

CREATE TRIGGER property_scores_search_projection_upsert
AFTER INSERT OR UPDATE ON property_scores
FOR EACH ROW
WHEN (NEW.tenant_id IS NULL)
EXECUTE FUNCTION enqueue_property_search_projection_trigger();

CREATE TRIGGER property_scores_search_projection_delete
AFTER DELETE ON property_scores
FOR EACH ROW
WHEN (OLD.tenant_id IS NULL)
EXECUTE FUNCTION enqueue_property_search_projection_trigger();

CREATE TRIGGER risk_assessments_search_projection_upsert
AFTER INSERT OR UPDATE ON risk_assessments
FOR EACH ROW
WHEN (NEW.tenant_id IS NULL)
EXECUTE FUNCTION enqueue_property_search_projection_trigger();

CREATE TRIGGER risk_assessments_search_projection_delete
AFTER DELETE ON risk_assessments
FOR EACH ROW
WHEN (OLD.tenant_id IS NULL)
EXECUTE FUNCTION enqueue_property_search_projection_trigger();

REVOKE ALL ON FUNCTION enqueue_property_search_projection_trigger() FROM PUBLIC;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_search_operator') THEN
    CREATE ROLE eagleeye_search_operator
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION enqueue_property_search_reindex(
  after_property_id uuid,
  batch_limit integer
)
RETURNS TABLE (
  enqueued_count integer,
  next_cursor uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF batch_limit < 1 OR batch_limit > 10000 THEN
    RAISE EXCEPTION 'batch_limit must be between 1 and 10000';
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT property.property_id
    FROM properties property
    WHERE (after_property_id IS NULL OR property.property_id > after_property_id)
    ORDER BY property.property_id
    LIMIT batch_limit
  ),
  enqueued AS (
    INSERT INTO property_search_outbox (
      property_id,
      generation,
      status,
      available_at,
      lease_expires_at,
      claimed_by,
      attempts,
      last_error_code,
      updated_at
    )
    SELECT candidate.property_id, 1, 'pending', now(), NULL, NULL, 0, NULL, now()
    FROM candidates candidate
    ON CONFLICT (property_id) DO UPDATE
    SET generation = property_search_outbox.generation + 1,
        status = 'pending',
        available_at = now(),
        lease_expires_at = NULL,
        claimed_by = NULL,
        attempts = 0,
        last_error_code = NULL,
        updated_at = now()
    RETURNING property_id
  )
  SELECT count(*)::integer, max(property_id)
  FROM enqueued;
END;
$$;

REVOKE ALL ON FUNCTION enqueue_property_search_reindex(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION enqueue_property_search_reindex(uuid, integer)
  TO eagleeye_search_operator;
