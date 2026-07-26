BEGIN;

ALTER FUNCTION persist_normalized_property_record(jsonb, jsonb)
  RESET plpgsql.variable_conflict;

COMMIT;
