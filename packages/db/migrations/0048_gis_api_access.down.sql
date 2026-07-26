BEGIN;

REVOKE SELECT ON TABLE
  neighborhoods,
  property_neighborhoods,
  neighborhood_statistics,
  schools,
  school_attendance_zones,
  school_ratings,
  property_school_assignments,
  property_crime_statistics,
  flood_zones,
  property_flood_risk,
  hazard_zones,
  property_hazard_exposures,
  environmental_sites,
  property_environmental_risks
FROM eagleeye_runtime;

COMMIT;
