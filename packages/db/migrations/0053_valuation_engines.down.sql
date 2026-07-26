REVOKE ALL ON FUNCTION persist_investment_recommendation(uuid, uuid, uuid, text, text, numeric, numeric, numeric, numeric, numeric, jsonb, jsonb, jsonb, text, text)
  FROM eagleeye_valuation_engine;
REVOKE ALL ON FUNCTION persist_rent_estimate(uuid, uuid, text, numeric, numeric, numeric, numeric, date, jsonb, jsonb, jsonb, text)
  FROM eagleeye_valuation_engine;
REVOKE ALL ON FUNCTION persist_arv_estimate(uuid, uuid, text, numeric, numeric, numeric, numeric, date, jsonb, jsonb, jsonb, text)
  FROM eagleeye_valuation_engine;
REVOKE ALL ON FUNCTION find_rental_comparable_candidates(uuid, date, numeric, integer, integer)
  FROM eagleeye_valuation_engine;
REVOKE ALL ON FUNCTION find_sale_comparable_candidates(uuid, date, numeric, integer, integer)
  FROM eagleeye_valuation_engine;

DROP FUNCTION IF EXISTS persist_investment_recommendation(uuid, uuid, uuid, text, text, numeric, numeric, numeric, numeric, numeric, jsonb, jsonb, jsonb, text, text);
DROP FUNCTION IF EXISTS persist_rent_estimate(uuid, uuid, text, numeric, numeric, numeric, numeric, date, jsonb, jsonb, jsonb, text);
DROP FUNCTION IF EXISTS persist_arv_estimate(uuid, uuid, text, numeric, numeric, numeric, numeric, date, jsonb, jsonb, jsonb, text);
DROP FUNCTION IF EXISTS find_rental_comparable_candidates(uuid, date, numeric, integer, integer);
DROP FUNCTION IF EXISTS find_sale_comparable_candidates(uuid, date, numeric, integer, integer);

DROP TABLE IF EXISTS investment_recommendations;
DROP TABLE IF EXISTS rental_comparables;
DROP TABLE IF EXISTS rental_comparable_sets;

DROP INDEX IF EXISTS uq_rent_estimates_idempotency;
ALTER TABLE rent_estimates
  DROP CONSTRAINT IF EXISTS ck_rent_estimates_idempotency,
  DROP CONSTRAINT IF EXISTS ck_rent_estimates_engine_version,
  DROP CONSTRAINT IF EXISTS ck_rent_estimates_values,
  DROP COLUMN IF EXISTS idempotency_key,
  DROP COLUMN IF EXISTS engine_version;

DROP INDEX IF EXISTS uq_valuations_idempotency;
ALTER TABLE valuations
  DROP CONSTRAINT IF EXISTS ck_valuations_idempotency,
  DROP CONSTRAINT IF EXISTS ck_valuations_engine_version,
  DROP CONSTRAINT IF EXISTS ck_valuations_interval,
  DROP COLUMN IF EXISTS idempotency_key,
  DROP COLUMN IF EXISTS engine_version;

DROP ROLE IF EXISTS eagleeye_valuation_engine;
