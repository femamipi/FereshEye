BEGIN;

ALTER FUNCTION persist_normalized_property_record(jsonb, jsonb)
  SET plpgsql.variable_conflict = 'use_variable';

COMMIT;
