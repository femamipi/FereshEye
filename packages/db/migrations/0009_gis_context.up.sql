CREATE TABLE neighborhoods (
  neighborhood_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_id uuid NOT NULL REFERENCES states(state_id),
  county_id uuid NOT NULL REFERENCES counties(county_id),
  name text NOT NULL,
  neighborhood_type text NOT NULL,
  external_geo_id text,
  geometry geometry(MultiPolygon, 4326) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_neighborhoods (
  property_neighborhood_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  neighborhood_id uuid NOT NULL REFERENCES neighborhoods(neighborhood_id) ON DELETE CASCADE,
  match_method text NOT NULL,
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, neighborhood_id)
);

CREATE TABLE neighborhood_statistics (
  neighborhood_stat_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  neighborhood_id uuid NOT NULL REFERENCES neighborhoods(neighborhood_id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  median_sale_price numeric(14,2),
  avg_sale_price numeric(14,2),
  median_price_per_sqft numeric(12,2),
  sales_count int,
  active_listing_count int,
  months_supply numeric(8,2),
  median_dom numeric(8,2),
  rent_median numeric(14,2),
  rent_growth_yoy numeric(10,4),
  price_growth_mom numeric(10,4),
  price_growth_yoy numeric(10,4),
  foreclosure_rate numeric(10,6),
  vacancy_rate numeric(10,6),
  investor_purchase_share numeric(10,6),
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (neighborhood_id, period_start, period_end)
);

CREATE TABLE schools (
  school_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_id uuid NOT NULL REFERENCES states(state_id),
  county_id uuid REFERENCES counties(county_id),
  school_name text NOT NULL,
  school_type text,
  grade_min text,
  grade_max text,
  district_name text,
  address text,
  latitude numeric(10,7),
  longitude numeric(10,7),
  geom geometry(Point, 4326),
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE school_attendance_zones (
  school_zone_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(school_id) ON DELETE CASCADE,
  school_year text NOT NULL,
  grade_level text,
  geometry geometry(MultiPolygon, 4326) NOT NULL,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE school_ratings (
  school_rating_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(school_id) ON DELETE CASCADE,
  rating_year int NOT NULL,
  overall_rating numeric(6,3),
  academic_rating numeric(6,3),
  equity_rating numeric(6,3),
  college_readiness_rating numeric(6,3),
  source_rating_scale text,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, rating_year, data_source_id)
);

CREATE TABLE property_school_assignments (
  property_school_assignment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(school_id),
  school_zone_id uuid REFERENCES school_attendance_zones(school_zone_id),
  school_year text,
  distance_miles numeric(8,4),
  assignment_method text NOT NULL,
  confidence_score numeric(5,4),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crime_incidents (
  crime_incident_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_external_id text,
  state_id uuid NOT NULL REFERENCES states(state_id),
  county_id uuid REFERENCES counties(county_id),
  incident_date date NOT NULL,
  offense_category text NOT NULL,
  offense_type text,
  severity text,
  latitude numeric(10,7),
  longitude numeric(10,7),
  geom geometry(Point, 4326),
  block_address text,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_crime_statistics (
  property_crime_stat_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  radius_miles numeric(6,3) NOT NULL,
  total_incidents int,
  violent_incidents int,
  property_incidents int,
  crime_index numeric(10,4),
  percentile_county numeric(8,4),
  calculated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, period_start, period_end, radius_miles)
);

CREATE TABLE flood_zones (
  flood_zone_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_id uuid NOT NULL REFERENCES states(state_id),
  county_id uuid REFERENCES counties(county_id),
  zone_code text NOT NULL,
  zone_subtype text,
  flood_risk_category text,
  firm_panel text,
  effective_date date,
  geometry geometry(MultiPolygon, 4326) NOT NULL,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_flood_risk (
  property_flood_risk_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  flood_zone_id uuid REFERENCES flood_zones(flood_zone_id),
  zone_code text,
  in_special_flood_hazard_area boolean,
  base_flood_elevation numeric(8,2),
  property_elevation numeric(8,2),
  flood_depth_estimate numeric(8,2),
  annual_probability numeric(10,6),
  risk_score numeric(5,4),
  effective_date date,
  calculated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, effective_date)
);

CREATE TABLE hazard_zones (
  hazard_zone_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_id uuid NOT NULL REFERENCES states(state_id),
  county_id uuid REFERENCES counties(county_id),
  hazard_type text NOT NULL,
  hazard_category text,
  severity text,
  risk_score numeric(5,4),
  effective_date date,
  geometry geometry(MultiPolygon, 4326) NOT NULL,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_hazard_exposures (
  property_hazard_exposure_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  hazard_zone_id uuid NOT NULL REFERENCES hazard_zones(hazard_zone_id) ON DELETE CASCADE,
  hazard_type text NOT NULL,
  severity text,
  exposure_score numeric(5,4),
  distance_to_zone_miles numeric(8,4),
  intersects_zone boolean NOT NULL,
  calculated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, hazard_zone_id)
);

CREATE TABLE environmental_sites (
  environmental_site_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_name text,
  site_type text NOT NULL,
  regulatory_program text,
  status text,
  address text,
  state_id uuid NOT NULL REFERENCES states(state_id),
  county_id uuid REFERENCES counties(county_id),
  latitude numeric(10,7),
  longitude numeric(10,7),
  geom geometry(Point, 4326),
  data_source_id uuid REFERENCES data_sources(data_source_id),
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_environmental_risks (
  property_environmental_risk_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  environmental_site_id uuid REFERENCES environmental_sites(environmental_site_id),
  risk_type text NOT NULL,
  distance_miles numeric(8,4),
  risk_score numeric(5,4),
  severity text,
  evidence jsonb,
  calculated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_neighborhoods_geometry ON neighborhoods USING gist(geometry);
CREATE INDEX idx_neighborhood_statistics_period ON neighborhood_statistics(neighborhood_id, period_start DESC);
CREATE INDEX idx_schools_geom ON schools USING gist(geom);
CREATE INDEX idx_school_zones_geometry ON school_attendance_zones USING gist(geometry);
CREATE INDEX idx_school_ratings_year ON school_ratings(school_id, rating_year DESC);
CREATE INDEX idx_crime_incidents_geom ON crime_incidents USING gist(geom);
CREATE INDEX idx_crime_incidents_county_date ON crime_incidents(county_id, incident_date DESC);
CREATE INDEX idx_flood_zones_geometry ON flood_zones USING gist(geometry);
CREATE INDEX idx_property_flood_risk_property ON property_flood_risk(property_id, calculated_at DESC);
CREATE INDEX idx_hazard_zones_geometry ON hazard_zones USING gist(geometry);
CREATE INDEX idx_property_hazard_exposures_property ON property_hazard_exposures(property_id, hazard_type);
CREATE INDEX idx_environmental_sites_geom ON environmental_sites USING gist(geom);
CREATE INDEX idx_property_environmental_risks_property ON property_environmental_risks(property_id, risk_score DESC);
