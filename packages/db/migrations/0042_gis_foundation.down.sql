BEGIN;

REVOKE EXECUTE ON FUNCTION
  start_spatial_enrichment_run(uuid, uuid, text, integer),
  renew_spatial_enrichment_lease(uuid, text, integer),
  list_properties_for_spatial_enrichment(uuid, uuid, integer),
  finish_spatial_enrichment_run(uuid, text, text, jsonb, text)
FROM eagleeye_ingestion;

DROP FUNCTION finish_spatial_enrichment_run(uuid, text, text, jsonb, text);
DROP FUNCTION list_properties_for_spatial_enrichment(uuid, uuid, integer);
DROP FUNCTION renew_spatial_enrichment_lease(uuid, text, integer);
DROP FUNCTION start_spatial_enrichment_run(uuid, uuid, text, integer);

ALTER TABLE hazard_zones DROP CONSTRAINT chk_hazard_zones_geometry_valid;
ALTER TABLE flood_zones DROP CONSTRAINT chk_flood_zones_geometry_valid;
ALTER TABLE school_attendance_zones DROP CONSTRAINT chk_school_zones_geometry_valid;
ALTER TABLE neighborhoods DROP CONSTRAINT chk_neighborhoods_geometry_valid;

DROP INDEX idx_property_environmental_risks_site;
DROP INDEX idx_property_crime_statistics_property_period;
DROP INDEX uq_property_school_assignment;
DROP INDEX idx_property_school_assignments_property;
DROP INDEX idx_property_neighborhoods_property;

DROP TABLE spatial_enrichment_runs;
DROP TABLE property_coordinate_observations;

ALTER TABLE properties
  DROP CONSTRAINT chk_properties_geom_wgs84,
  DROP CONSTRAINT chk_properties_spatial_pair,
  DROP COLUMN canonical_coordinate_method,
  DROP COLUMN canonical_coordinate_observed_at;

COMMIT;
