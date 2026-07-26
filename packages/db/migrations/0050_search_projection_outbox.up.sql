DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_search_indexer') THEN
    CREATE ROLE eagleeye_search_indexer
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE property_search_outbox (
  property_id uuid PRIMARY KEY,
  generation bigint NOT NULL DEFAULT 1 CHECK (generation > 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'indexing', 'dead')),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz,
  claimed_by text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'indexing' AND lease_expires_at IS NOT NULL AND claimed_by IS NOT NULL)
    OR (status <> 'indexing' AND lease_expires_at IS NULL AND claimed_by IS NULL)
  )
);

CREATE INDEX idx_property_search_outbox_claim
  ON property_search_outbox(status, available_at, property_id)
  WHERE status IN ('pending', 'indexing');

CREATE OR REPLACE FUNCTION enqueue_property_search_projection(target_property_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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
  VALUES (target_property_id, 1, 'pending', now(), NULL, NULL, 0, NULL, now())
  ON CONFLICT (property_id) DO UPDATE
  SET generation = property_search_outbox.generation + 1,
      status = 'pending',
      available_at = now(),
      lease_expires_at = NULL,
      claimed_by = NULL,
      attempts = 0,
      last_error_code = NULL,
      updated_at = now();
$$;

CREATE OR REPLACE FUNCTION enqueue_property_search_projection_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target_property_id uuid;
BEGIN
  target_property_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.property_id ELSE NEW.property_id END;
  PERFORM enqueue_property_search_projection(target_property_id);
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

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

CREATE TRIGGER valuations_search_projection
AFTER INSERT OR UPDATE OR DELETE ON valuations
FOR EACH ROW EXECUTE FUNCTION enqueue_property_search_projection_trigger();

CREATE TRIGGER rent_estimates_search_projection
AFTER INSERT OR UPDATE OR DELETE ON rent_estimates
FOR EACH ROW EXECUTE FUNCTION enqueue_property_search_projection_trigger();

CREATE OR REPLACE FUNCTION claim_property_search_projections(
  worker_name text,
  batch_limit integer,
  lease_seconds integer
)
RETURNS TABLE (
  property_id uuid,
  generation bigint,
  document jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF worker_name IS NULL OR btrim(worker_name) = '' OR length(worker_name) > 200 THEN
    RAISE EXCEPTION 'worker_name must be present and at most 200 characters';
  END IF;
  IF batch_limit < 1 OR batch_limit > 1000 THEN
    RAISE EXCEPTION 'batch_limit must be between 1 and 1000';
  END IF;
  IF lease_seconds < 10 OR lease_seconds > 3600 THEN
    RAISE EXCEPTION 'lease_seconds must be between 10 and 3600';
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT outbox.property_id
    FROM property_search_outbox outbox
    WHERE (
        outbox.status = 'pending' AND outbox.available_at <= now()
      ) OR (
        outbox.status = 'indexing' AND outbox.lease_expires_at <= now()
      )
    ORDER BY outbox.available_at, outbox.property_id
    FOR UPDATE SKIP LOCKED
    LIMIT batch_limit
  ),
  claimed AS (
    UPDATE property_search_outbox outbox
    SET status = 'indexing',
        claimed_by = worker_name,
        lease_expires_at = now() + make_interval(secs => lease_seconds),
        attempts = outbox.attempts + 1,
        updated_at = now()
    FROM candidates
    WHERE outbox.property_id = candidates.property_id
    RETURNING outbox.property_id, outbox.generation
  )
  SELECT
    claimed.property_id,
    claimed.generation,
    CASE WHEN property.property_id IS NULL OR property.record_status <> 'active'
      THEN NULL
      ELSE jsonb_strip_nulls(jsonb_build_object(
        'schemaVersion', 1,
        'propertyId', property.property_id,
        'normalizedAddress', property.normalized_address,
        'stateCode', property.state_code,
        'countyName', county.county_name,
        'city', property.city,
        'postalCode', property.postal_code,
        'propertyType', property.property_type,
        'bedrooms', property.bedrooms,
        'bathrooms', property.bathrooms,
        'buildingSqft', property.building_sqft,
        'lotSqft', property.lot_sqft,
        'location', CASE WHEN property.geom IS NULL THEN NULL ELSE jsonb_build_object(
          'lat', ST_Y(property.geom),
          'lon', ST_X(property.geom)
        ) END,
        'lifecycleStage', property.current_lifecycle_stage,
        'dataConfidenceScore', property.data_confidence_score,
        'unifiedScore', score.unified_score,
        'riskScore', risk.overall_risk_score,
        'marketValue', market.estimated_value,
        'arv', arv.estimated_value,
        'rentEstimate', rent.monthly_rent_estimate,
        'updatedAt', greatest(
          property.updated_at,
          COALESCE(score.scored_at, '-infinity'::timestamptz),
          COALESCE(risk.assessed_at, '-infinity'::timestamptz),
          COALESCE(market.created_at, '-infinity'::timestamptz),
          COALESCE(arv.created_at, '-infinity'::timestamptz),
          COALESCE(rent.created_at, '-infinity'::timestamptz)
        )
      ))
    END AS document
  FROM claimed
  LEFT JOIN properties property ON property.property_id = claimed.property_id
  LEFT JOIN counties county ON county.county_id = property.county_id
  LEFT JOIN LATERAL (
    SELECT property_score.unified_score, property_score.scored_at
    FROM property_scores property_score
    WHERE property_score.property_id = property.property_id
      AND property_score.tenant_id IS NULL
    ORDER BY property_score.scored_at DESC, property_score.property_score_id DESC
    LIMIT 1
  ) score ON true
  LEFT JOIN LATERAL (
    SELECT assessment.overall_risk_score, assessment.assessed_at
    FROM risk_assessments assessment
    WHERE assessment.property_id = property.property_id
      AND assessment.tenant_id IS NULL
    ORDER BY assessment.assessed_at DESC, assessment.risk_assessment_id DESC
    LIMIT 1
  ) risk ON true
  LEFT JOIN LATERAL (
    SELECT valuation.estimated_value, valuation.created_at
    FROM valuations valuation
    WHERE valuation.property_id = property.property_id
      AND valuation.valuation_type = 'market_value'
    ORDER BY valuation.valuation_date DESC, valuation.valuation_id DESC
    LIMIT 1
  ) market ON true
  LEFT JOIN LATERAL (
    SELECT valuation.estimated_value, valuation.created_at
    FROM valuations valuation
    WHERE valuation.property_id = property.property_id
      AND valuation.valuation_type = 'arv'
    ORDER BY valuation.valuation_date DESC, valuation.valuation_id DESC
    LIMIT 1
  ) arv ON true
  LEFT JOIN LATERAL (
    SELECT estimate.monthly_rent_estimate, estimate.created_at
    FROM rent_estimates estimate
    WHERE estimate.property_id = property.property_id
    ORDER BY estimate.estimate_date DESC, estimate.rent_estimate_id DESC
    LIMIT 1
  ) rent ON true;
END;
$$;

CREATE OR REPLACE FUNCTION complete_property_search_projection(
  target_property_id uuid,
  expected_generation bigint,
  worker_name text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  affected integer;
BEGIN
  DELETE FROM property_search_outbox
  WHERE property_id = target_property_id
    AND generation = expected_generation
    AND status = 'indexing'
    AND claimed_by = worker_name
    AND lease_expires_at > now();
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$$;

CREATE OR REPLACE FUNCTION fail_property_search_projection(
  target_property_id uuid,
  expected_generation bigint,
  worker_name text,
  error_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  affected integer;
BEGIN
  IF error_code IS NULL OR error_code !~ '^[A-Z0-9_]{1,80}$' THEN
    RAISE EXCEPTION 'error_code must be a sanitized machine code';
  END IF;

  UPDATE property_search_outbox
  SET status = CASE WHEN attempts >= 10 THEN 'dead' ELSE 'pending' END,
      available_at = CASE WHEN attempts >= 10 THEN available_at
        ELSE now() + make_interval(secs => least(900, 5 * (2 ^ least(attempts, 8))::integer))
      END,
      claimed_by = NULL,
      lease_expires_at = NULL,
      last_error_code = error_code,
      updated_at = now()
  WHERE property_id = target_property_id
    AND generation = expected_generation
    AND status = 'indexing'
    AND claimed_by = worker_name;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$$;

REVOKE ALL ON TABLE property_search_outbox FROM PUBLIC;
REVOKE ALL ON FUNCTION enqueue_property_search_projection(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION claim_property_search_projections(text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION complete_property_search_projection(uuid, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION fail_property_search_projection(uuid, bigint, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION claim_property_search_projections(text, integer, integer)
  TO eagleeye_search_indexer;
GRANT EXECUTE ON FUNCTION complete_property_search_projection(uuid, bigint, text)
  TO eagleeye_search_indexer;
GRANT EXECUTE ON FUNCTION fail_property_search_projection(uuid, bigint, text, text)
  TO eagleeye_search_indexer;

INSERT INTO property_search_outbox(property_id)
SELECT property_id
FROM properties
ON CONFLICT (property_id) DO NOTHING;
