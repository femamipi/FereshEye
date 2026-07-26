BEGIN;
DROP FUNCTION IF EXISTS mark_raw_record_normalization_failed(uuid, timestamptz, text);
COMMIT;
