BEGIN;

REVOKE EXECUTE ON FUNCTION calculate_property_crime_statistics_batch(jsonb, date)
  FROM eagleeye_ingestion;
DROP FUNCTION calculate_property_crime_statistics_batch(jsonb, date);
DROP INDEX idx_property_crime_statistics_county_cohort;
ALTER TABLE property_crime_statistics DROP COLUMN county_id;

COMMIT;
