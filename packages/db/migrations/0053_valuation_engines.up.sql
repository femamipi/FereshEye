DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eagleeye_valuation_engine') THEN
    CREATE ROLE eagleeye_valuation_engine
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

ALTER TABLE valuations
  ADD COLUMN engine_version text,
  ADD COLUMN idempotency_key text,
  ADD CONSTRAINT ck_valuations_interval
    CHECK (
      (low_value IS NULL OR low_value <= estimated_value)
      AND (high_value IS NULL OR high_value >= estimated_value)
    ),
  ADD CONSTRAINT ck_valuations_engine_version
    CHECK (engine_version IS NULL OR engine_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  ADD CONSTRAINT ck_valuations_idempotency
    CHECK (idempotency_key IS NULL OR idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$');

CREATE UNIQUE INDEX uq_valuations_idempotency
  ON valuations(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE rent_estimates
  ADD COLUMN engine_version text,
  ADD COLUMN idempotency_key text,
  ADD CONSTRAINT ck_rent_estimates_values
    CHECK (
      monthly_rent_estimate >= 0
      AND (low_rent IS NULL OR low_rent <= monthly_rent_estimate)
      AND (high_rent IS NULL OR high_rent >= monthly_rent_estimate)
      AND (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1)
    ),
  ADD CONSTRAINT ck_rent_estimates_engine_version
    CHECK (engine_version IS NULL OR engine_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  ADD CONSTRAINT ck_rent_estimates_idempotency
    CHECK (idempotency_key IS NULL OR idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$');

CREATE UNIQUE INDEX uq_rent_estimates_idempotency
  ON rent_estimates(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE rental_comparable_sets (
  rental_comp_set_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  rent_estimate_id uuid NOT NULL UNIQUE REFERENCES rent_estimates(rent_estimate_id) ON DELETE CASCADE,
  engine_version text NOT NULL CHECK (engine_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(parameters) = 'object'),
  generated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rental_comparables (
  rental_comparable_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rental_comp_set_id uuid NOT NULL REFERENCES rental_comparable_sets(rental_comp_set_id) ON DELETE CASCADE,
  comparable_property_id uuid NOT NULL REFERENCES properties(property_id),
  rental_listing_id uuid NOT NULL REFERENCES rental_listings(rental_listing_id),
  distance_miles numeric(8,4) NOT NULL CHECK (distance_miles >= 0),
  similarity_score numeric(5,4) NOT NULL CHECK (similarity_score BETWEEN 0 AND 1),
  source_monthly_rent numeric(14,2) NOT NULL CHECK (source_monthly_rent >= 0),
  adjusted_monthly_rent numeric(14,2) NOT NULL CHECK (adjusted_monthly_rent >= 0),
  adjustment_details jsonb NOT NULL CHECK (jsonb_typeof(adjustment_details) = 'object'),
  rank_order integer NOT NULL CHECK (rank_order BETWEEN 1 AND 50),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rental_comp_set_id, comparable_property_id, rental_listing_id),
  UNIQUE (rental_comp_set_id, rank_order)
);

CREATE INDEX idx_rental_comparable_sets_property_generated
  ON rental_comparable_sets(property_id, generated_at DESC);
CREATE INDEX idx_rental_comparables_set_rank
  ON rental_comparables(rental_comp_set_id, rank_order);

CREATE TABLE investment_recommendations (
  investment_recommendation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  valuation_id uuid NOT NULL REFERENCES valuations(valuation_id),
  rent_estimate_id uuid REFERENCES rent_estimates(rent_estimate_id),
  strategy text NOT NULL CHECK (strategy IN ('flip', 'rental')),
  decision text NOT NULL CHECK (decision IN ('pursue', 'review', 'decline')),
  maximum_allowable_offer numeric(14,2) NOT NULL CHECK (maximum_allowable_offer >= 0),
  recommended_offer numeric(14,2) NOT NULL CHECK (recommended_offer >= 0),
  confidence_score numeric(5,4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  risk_buffer numeric(14,2) NOT NULL CHECK (risk_buffer >= 0),
  expected_return numeric(12,6),
  scenarios jsonb NOT NULL CHECK (jsonb_typeof(scenarios) = 'object'),
  assumptions jsonb NOT NULL CHECK (jsonb_typeof(assumptions) = 'object'),
  explanation jsonb NOT NULL CHECK (jsonb_typeof(explanation) = 'object'),
  engine_version text NOT NULL CHECK (engine_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key)
);

ALTER TABLE investment_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE investment_recommendations FORCE ROW LEVEL SECURITY;
CREATE POLICY investment_recommendations_tenant_isolation ON investment_recommendations
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE INDEX idx_investment_recommendations_tenant_property
  ON investment_recommendations(tenant_id, property_id, created_at DESC);

CREATE OR REPLACE FUNCTION find_sale_comparable_candidates(
  requested_property_id uuid,
  requested_as_of_date date,
  requested_radius_miles numeric DEFAULT 5,
  requested_max_age_days integer DEFAULT 730,
  requested_limit integer DEFAULT 50
)
RETURNS TABLE (
  property_id uuid,
  source_id uuid,
  event_date date,
  price numeric,
  distance_miles numeric,
  property_type text,
  living_area_sqft integer,
  bedrooms numeric,
  bathrooms numeric,
  year_built integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    candidate.property_id,
    sale.sale_id,
    sale.sale_date,
    sale.sale_price,
    ST_Distance(subject.geog, candidate.geog) / 1609.344,
    candidate.property_type,
    COALESCE(candidate.living_sqft, candidate.building_sqft),
    candidate.bedrooms,
    candidate.bathrooms,
    candidate.year_built
  FROM properties subject
  JOIN properties candidate
    ON candidate.county_id = subject.county_id
   AND candidate.property_type = subject.property_type
   AND candidate.property_id <> subject.property_id
   AND candidate.geog IS NOT NULL
  JOIN property_sales sale
    ON sale.property_id = candidate.property_id
  WHERE subject.property_id = requested_property_id
    AND subject.geog IS NOT NULL
    AND requested_as_of_date IS NOT NULL
    AND requested_radius_miles > 0 AND requested_radius_miles <= 25
    AND requested_max_age_days BETWEEN 1 AND 3650
    AND requested_limit BETWEEN 3 AND 100
    AND sale.sale_date BETWEEN requested_as_of_date - requested_max_age_days
                           AND requested_as_of_date
    AND sale.sale_price > 0
    AND sale.arms_length_flag IS TRUE
    AND ST_DWithin(subject.geog, candidate.geog, requested_radius_miles * 1609.344)
  ORDER BY subject.geog <-> candidate.geog, sale.sale_date DESC, sale.sale_id
  LIMIT requested_limit;
$$;

CREATE OR REPLACE FUNCTION find_rental_comparable_candidates(
  requested_property_id uuid,
  requested_as_of_date date,
  requested_radius_miles numeric DEFAULT 5,
  requested_max_age_days integer DEFAULT 365,
  requested_limit integer DEFAULT 50
)
RETURNS TABLE (
  property_id uuid,
  source_id uuid,
  observed_at date,
  monthly_rent numeric,
  distance_miles numeric,
  property_type text,
  living_area_sqft integer,
  bedrooms numeric,
  bathrooms numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    candidate.property_id,
    listing.rental_listing_id,
    listing.listed_date,
    listing.monthly_rent,
    ST_Distance(subject.geog, candidate.geog) / 1609.344,
    candidate.property_type,
    COALESCE(candidate.living_sqft, candidate.building_sqft),
    COALESCE(listing.bedrooms, candidate.bedrooms),
    COALESCE(listing.bathrooms, candidate.bathrooms)
  FROM properties subject
  JOIN properties candidate
    ON candidate.county_id = subject.county_id
   AND candidate.property_type = subject.property_type
   AND candidate.property_id <> subject.property_id
   AND candidate.geog IS NOT NULL
  JOIN rental_listings listing
    ON listing.property_id = candidate.property_id
  WHERE subject.property_id = requested_property_id
    AND subject.geog IS NOT NULL
    AND requested_as_of_date IS NOT NULL
    AND requested_radius_miles > 0 AND requested_radius_miles <= 25
    AND requested_max_age_days BETWEEN 1 AND 1095
    AND requested_limit BETWEEN 3 AND 100
    AND listing.listed_date BETWEEN requested_as_of_date - requested_max_age_days
                                AND requested_as_of_date
    AND listing.monthly_rent > 0
    AND COALESCE(listing.short_term_rental_flag, false) IS FALSE
    AND ST_DWithin(subject.geog, candidate.geog, requested_radius_miles * 1609.344)
  ORDER BY subject.geog <-> candidate.geog, listing.listed_date DESC,
           listing.rental_listing_id
  LIMIT requested_limit;
$$;

CREATE OR REPLACE FUNCTION persist_arv_estimate(
  requested_property_id uuid,
  requested_model_version_id uuid,
  requested_engine_version text,
  requested_estimate numeric,
  requested_low numeric,
  requested_high numeric,
  requested_confidence numeric,
  requested_valuation_date date,
  requested_explanation jsonb,
  requested_parameters jsonb,
  requested_comparables jsonb,
  requested_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_valuation_id uuid;
  selected_comp_set_id uuid;
  existing valuations%ROWTYPE;
  inserted_comparable_count integer;
BEGIN
  IF requested_engine_version !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'
     OR requested_estimate < 0
     OR requested_low < 0 OR requested_low > requested_estimate
     OR requested_high < requested_estimate
     OR requested_confidence NOT BETWEEN 0 AND 1
     OR requested_valuation_date IS NULL
     OR jsonb_typeof(requested_explanation) <> 'object'
     OR jsonb_typeof(requested_parameters) <> 'object'
     OR jsonb_typeof(requested_comparables) <> 'array'
     OR jsonb_array_length(requested_comparables) NOT BETWEEN 3 AND 50
     OR requested_idempotency_key !~ '^[A-Za-z0-9:_-]{1,200}$' THEN
    RAISE EXCEPTION 'invalid ARV estimate';
  END IF;

  INSERT INTO valuations (
    property_id, valuation_type, model_version_id, estimated_value, low_value,
    high_value, confidence_score, valuation_date, explanation, engine_version,
    idempotency_key
  )
  VALUES (
    requested_property_id, 'arv', requested_model_version_id, requested_estimate,
    requested_low, requested_high, requested_confidence, requested_valuation_date,
    requested_explanation, requested_engine_version, requested_idempotency_key
  )
  ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
  RETURNING valuation_id INTO selected_valuation_id;

  IF selected_valuation_id IS NULL THEN
    SELECT * INTO existing FROM valuations WHERE idempotency_key = requested_idempotency_key;
    IF existing.property_id IS DISTINCT FROM requested_property_id
       OR existing.valuation_type <> 'arv'
       OR existing.estimated_value IS DISTINCT FROM requested_estimate::numeric(14,2)
       OR existing.low_value IS DISTINCT FROM requested_low::numeric(14,2)
       OR existing.high_value IS DISTINCT FROM requested_high::numeric(14,2)
       OR existing.confidence_score IS DISTINCT FROM requested_confidence::numeric(5,4)
       OR existing.engine_version IS DISTINCT FROM requested_engine_version THEN
      RAISE EXCEPTION 'ARV idempotency key was reused with different inputs';
    END IF;
    RETURN existing.valuation_id;
  END IF;

  INSERT INTO comparable_sales_sets (
    subject_property_id, valuation_id, comp_model_version_id, strategy, parameters
  )
  VALUES (
    requested_property_id, selected_valuation_id, requested_model_version_id,
    requested_engine_version, requested_parameters
  )
  RETURNING comp_set_id INTO selected_comp_set_id;

  INSERT INTO comparable_sales (
    comp_set_id, subject_property_id, comparable_property_id, sale_id,
    distance_miles, similarity_score, adjusted_sale_price, gross_adjustment_amount,
    net_adjustment_amount, adjustment_details, rank_order
  )
  SELECT
    selected_comp_set_id, requested_property_id, item.property_id, item.source_id,
    item.distance_miles, item.similarity, item.adjusted_price, item.gross_adjustment,
    item.net_adjustment, item.adjustments, item.rank_order
  FROM jsonb_to_recordset(requested_comparables) AS item(
    property_id uuid,
    source_id uuid,
    distance_miles numeric,
    similarity numeric,
    adjusted_price numeric,
    gross_adjustment numeric,
    net_adjustment numeric,
    adjustments jsonb,
    rank_order integer
  )
  JOIN property_sales source_sale
    ON source_sale.sale_id = item.source_id
   AND source_sale.property_id = item.property_id
  WHERE item.property_id <> requested_property_id;
  GET DIAGNOSTICS inserted_comparable_count = ROW_COUNT;
  IF inserted_comparable_count <> jsonb_array_length(requested_comparables) THEN
    RAISE EXCEPTION 'ARV comparable source evidence does not match its property';
  END IF;
  RETURN selected_valuation_id;
END;
$$;

CREATE OR REPLACE FUNCTION persist_rent_estimate(
  requested_property_id uuid,
  requested_model_version_id uuid,
  requested_engine_version text,
  requested_estimate numeric,
  requested_low numeric,
  requested_high numeric,
  requested_confidence numeric,
  requested_estimate_date date,
  requested_assumptions jsonb,
  requested_parameters jsonb,
  requested_comparables jsonb,
  requested_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_estimate_id uuid;
  selected_set_id uuid;
  existing rent_estimates%ROWTYPE;
  inserted_comparable_count integer;
BEGIN
  IF requested_engine_version !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'
     OR requested_estimate < 0
     OR requested_low < 0 OR requested_low > requested_estimate
     OR requested_high < requested_estimate
     OR requested_confidence NOT BETWEEN 0 AND 1
     OR requested_estimate_date IS NULL
     OR jsonb_typeof(requested_assumptions) <> 'object'
     OR jsonb_typeof(requested_parameters) <> 'object'
     OR jsonb_typeof(requested_comparables) <> 'array'
     OR jsonb_array_length(requested_comparables) NOT BETWEEN 3 AND 50
     OR requested_idempotency_key !~ '^[A-Za-z0-9:_-]{1,200}$' THEN
    RAISE EXCEPTION 'invalid rent estimate';
  END IF;

  INSERT INTO rent_estimates (
    property_id, model_version_id, estimate_date, monthly_rent_estimate,
    low_rent, high_rent, confidence_score, assumptions, engine_version,
    idempotency_key
  )
  VALUES (
    requested_property_id, requested_model_version_id, requested_estimate_date,
    requested_estimate, requested_low, requested_high, requested_confidence,
    requested_assumptions, requested_engine_version, requested_idempotency_key
  )
  ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
  RETURNING rent_estimate_id INTO selected_estimate_id;

  IF selected_estimate_id IS NULL THEN
    SELECT * INTO existing FROM rent_estimates WHERE idempotency_key = requested_idempotency_key;
    IF existing.property_id IS DISTINCT FROM requested_property_id
       OR existing.monthly_rent_estimate IS DISTINCT FROM requested_estimate::numeric(14,2)
       OR existing.low_rent IS DISTINCT FROM requested_low::numeric(14,2)
       OR existing.high_rent IS DISTINCT FROM requested_high::numeric(14,2)
       OR existing.confidence_score IS DISTINCT FROM requested_confidence::numeric(5,4)
       OR existing.engine_version IS DISTINCT FROM requested_engine_version THEN
      RAISE EXCEPTION 'rent idempotency key was reused with different inputs';
    END IF;
    RETURN existing.rent_estimate_id;
  END IF;

  INSERT INTO rental_comparable_sets (
    property_id, rent_estimate_id, engine_version, parameters
  )
  VALUES (
    requested_property_id, selected_estimate_id, requested_engine_version,
    requested_parameters
  )
  RETURNING rental_comp_set_id INTO selected_set_id;

  INSERT INTO rental_comparables (
    rental_comp_set_id, comparable_property_id, rental_listing_id, distance_miles,
    similarity_score, source_monthly_rent, adjusted_monthly_rent,
    adjustment_details, rank_order
  )
  SELECT
    selected_set_id, item.property_id, item.source_id, item.distance_miles,
    item.similarity, item.source_price, item.adjusted_price, item.adjustments,
    item.rank_order
  FROM jsonb_to_recordset(requested_comparables) AS item(
    property_id uuid,
    source_id uuid,
    distance_miles numeric,
    similarity numeric,
    source_price numeric,
    adjusted_price numeric,
    adjustments jsonb,
    rank_order integer
  )
  JOIN rental_listings source_listing
    ON source_listing.rental_listing_id = item.source_id
   AND source_listing.property_id = item.property_id
  WHERE item.property_id <> requested_property_id;
  GET DIAGNOSTICS inserted_comparable_count = ROW_COUNT;
  IF inserted_comparable_count <> jsonb_array_length(requested_comparables) THEN
    RAISE EXCEPTION 'rental comparable source evidence does not match its property';
  END IF;
  RETURN selected_estimate_id;
END;
$$;

CREATE OR REPLACE FUNCTION persist_investment_recommendation(
  requested_property_id uuid,
  requested_valuation_id uuid,
  requested_rent_estimate_id uuid,
  requested_strategy text,
  requested_decision text,
  requested_maximum_allowable_offer numeric,
  requested_recommended_offer numeric,
  requested_confidence numeric,
  requested_risk_buffer numeric,
  requested_expected_return numeric,
  requested_scenarios jsonb,
  requested_assumptions jsonb,
  requested_explanation jsonb,
  requested_engine_version text,
  requested_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_tenant_id uuid := app_current_tenant_id();
  selected_id uuid;
  existing investment_recommendations%ROWTYPE;
BEGIN
  IF selected_tenant_id IS NULL
     OR requested_strategy NOT IN ('flip', 'rental')
     OR requested_decision NOT IN ('pursue', 'review', 'decline')
     OR requested_maximum_allowable_offer < 0
     OR requested_recommended_offer < 0
     OR requested_confidence NOT BETWEEN 0 AND 1
     OR requested_risk_buffer < 0
     OR jsonb_typeof(requested_scenarios) <> 'object'
     OR jsonb_typeof(requested_assumptions) <> 'object'
     OR jsonb_typeof(requested_explanation) <> 'object'
     OR requested_engine_version !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'
     OR requested_idempotency_key !~ '^[A-Za-z0-9:_-]{1,200}$' THEN
    RAISE EXCEPTION 'invalid investment recommendation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM valuations valuation
    WHERE valuation.valuation_id = requested_valuation_id
      AND valuation.property_id = requested_property_id
  ) OR (
    requested_rent_estimate_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM rent_estimates estimate
      WHERE estimate.rent_estimate_id = requested_rent_estimate_id
        AND estimate.property_id = requested_property_id
    )
  ) THEN
    RAISE EXCEPTION 'recommendation evidence does not belong to the property';
  END IF;

  INSERT INTO investment_recommendations (
    tenant_id, property_id, valuation_id, rent_estimate_id, strategy, decision,
    maximum_allowable_offer, recommended_offer, confidence_score, risk_buffer,
    expected_return, scenarios, assumptions, explanation, engine_version,
    idempotency_key
  )
  VALUES (
    selected_tenant_id, requested_property_id, requested_valuation_id,
    requested_rent_estimate_id, requested_strategy, requested_decision,
    requested_maximum_allowable_offer, requested_recommended_offer,
    requested_confidence, requested_risk_buffer, requested_expected_return,
    requested_scenarios, requested_assumptions, requested_explanation,
    requested_engine_version, requested_idempotency_key
  )
  ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
  RETURNING investment_recommendation_id INTO selected_id;

  IF selected_id IS NULL THEN
    SELECT * INTO existing
    FROM investment_recommendations
    WHERE tenant_id = selected_tenant_id
      AND idempotency_key = requested_idempotency_key;
    IF existing.property_id IS DISTINCT FROM requested_property_id
       OR existing.valuation_id IS DISTINCT FROM requested_valuation_id
       OR existing.strategy IS DISTINCT FROM requested_strategy
       OR existing.recommended_offer IS DISTINCT FROM requested_recommended_offer::numeric(14,2)
       OR existing.engine_version IS DISTINCT FROM requested_engine_version THEN
      RAISE EXCEPTION 'recommendation idempotency key was reused with different inputs';
    END IF;
    RETURN existing.investment_recommendation_id;
  END IF;
  RETURN selected_id;
END;
$$;

REVOKE ALL ON TABLE rental_comparable_sets, rental_comparables,
  investment_recommendations FROM PUBLIC;
REVOKE ALL ON FUNCTION find_sale_comparable_candidates(uuid, date, numeric, integer, integer)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION find_rental_comparable_candidates(uuid, date, numeric, integer, integer)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION persist_arv_estimate(uuid, uuid, text, numeric, numeric, numeric, numeric, date, jsonb, jsonb, jsonb, text)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION persist_rent_estimate(uuid, uuid, text, numeric, numeric, numeric, numeric, date, jsonb, jsonb, jsonb, text)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION persist_investment_recommendation(uuid, uuid, uuid, text, text, numeric, numeric, numeric, numeric, numeric, jsonb, jsonb, jsonb, text, text)
  FROM PUBLIC;

GRANT EXECUTE ON FUNCTION find_sale_comparable_candidates(uuid, date, numeric, integer, integer)
  TO eagleeye_valuation_engine;
GRANT EXECUTE ON FUNCTION find_rental_comparable_candidates(uuid, date, numeric, integer, integer)
  TO eagleeye_valuation_engine;
GRANT EXECUTE ON FUNCTION persist_arv_estimate(uuid, uuid, text, numeric, numeric, numeric, numeric, date, jsonb, jsonb, jsonb, text)
  TO eagleeye_valuation_engine;
GRANT EXECUTE ON FUNCTION persist_rent_estimate(uuid, uuid, text, numeric, numeric, numeric, numeric, date, jsonb, jsonb, jsonb, text)
  TO eagleeye_valuation_engine;
GRANT EXECUTE ON FUNCTION persist_investment_recommendation(uuid, uuid, uuid, text, text, numeric, numeric, numeric, numeric, numeric, jsonb, jsonb, jsonb, text, text)
  TO eagleeye_valuation_engine;
