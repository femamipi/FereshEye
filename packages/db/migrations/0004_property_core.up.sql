CREATE TABLE parcels (
  parcel_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_id uuid NOT NULL REFERENCES states(state_id),
  county_id uuid NOT NULL REFERENCES counties(county_id),
  apn text NOT NULL,
  alternate_apn text,
  fips_code varchar(10) NOT NULL,
  legal_description text,
  land_use_code text,
  zoning_code text,
  parcel_area_sqft numeric(14,2) CHECK (parcel_area_sqft IS NULL OR parcel_area_sqft >= 0),
  centroid geometry(Point, 4326),
  boundary geometry(MultiPolygon, 4326),
  data_source_id uuid REFERENCES data_sources(data_source_id),
  source_confidence_score numeric(5,4) CHECK (source_confidence_score IS NULL OR source_confidence_score BETWEEN 0 AND 1),
  valid_from date,
  valid_to date CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from),
  is_current boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE properties (
  property_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_id uuid NOT NULL REFERENCES states(state_id),
  county_id uuid NOT NULL REFERENCES counties(county_id),
  parcel_id uuid REFERENCES parcels(parcel_id),
  canonical_address_id uuid,
  normalized_address text NOT NULL,
  street_number text,
  street_name text,
  unit_number text,
  city text,
  state_code char(2) NOT NULL CHECK (state_code IN ('LA', 'CA')),
  postal_code varchar(20),
  latitude numeric(10,7),
  longitude numeric(10,7),
  geog geography(Point, 4326),
  geom geometry(Point, 4326),
  property_type text NOT NULL CHECK (property_type IN ('single_family','condo','townhome','duplex','triplex','fourplex','manufactured','other')),
  property_subtype text,
  land_use_code text,
  zoning_code text,
  year_built int CHECK (year_built IS NULL OR year_built BETWEEN 1600 AND 2200),
  effective_year_built int CHECK (effective_year_built IS NULL OR effective_year_built BETWEEN 1600 AND 2200),
  bedrooms numeric(5,2) CHECK (bedrooms IS NULL OR bedrooms >= 0),
  bathrooms numeric(5,2) CHECK (bathrooms IS NULL OR bathrooms >= 0),
  building_sqft int CHECK (building_sqft IS NULL OR building_sqft >= 0),
  living_sqft int CHECK (living_sqft IS NULL OR living_sqft >= 0),
  lot_sqft int CHECK (lot_sqft IS NULL OR lot_sqft >= 0),
  stories numeric(4,2) CHECK (stories IS NULL OR stories >= 0),
  garage_spaces numeric(4,1) CHECK (garage_spaces IS NULL OR garage_spaces >= 0),
  pool_flag boolean,
  current_owner_id uuid,
  current_occupancy_status text,
  current_lifecycle_stage text NOT NULL DEFAULT 'discovered',
  data_confidence_score numeric(5,4) NOT NULL DEFAULT 0 CHECK (data_confidence_score BETWEEN 0 AND 1),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_addresses (
  address_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  address_type text NOT NULL CHECK (address_type IN ('site', 'mailing', 'alternate', 'raw')),
  raw_address text NOT NULL,
  normalized_address text NOT NULL,
  street_number text,
  street_direction text,
  street_name text,
  street_suffix text,
  unit_number text,
  city text,
  state_code char(2) NOT NULL,
  postal_code varchar(20),
  plus4 varchar(10),
  geocode_confidence numeric(5,4) CHECK (geocode_confidence IS NULL OR geocode_confidence BETWEEN 0 AND 1),
  data_source_id uuid REFERENCES data_sources(data_source_id),
  effective_from date,
  effective_to date CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from),
  is_current boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_physical_history (
  physical_history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  effective_date date,
  recorded_at timestamptz,
  property_type text,
  bedrooms numeric(5,2),
  bathrooms numeric(5,2),
  building_sqft int,
  living_sqft int,
  lot_sqft int,
  year_built int,
  condition_grade text,
  quality_grade text,
  raw_attributes jsonb,
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_lifecycle_events (
  lifecycle_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES tenants(tenant_id),
  previous_stage text,
  new_stage text NOT NULL,
  transition_reason text,
  actor_user_id uuid REFERENCES users(user_id),
  automated boolean NOT NULL DEFAULT false,
  supporting_evidence jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE properties
  ADD CONSTRAINT fk_properties_canonical_address
  FOREIGN KEY (canonical_address_id) REFERENCES property_addresses(address_id);

CREATE UNIQUE INDEX uq_parcels_current_apn ON parcels(county_id, apn, is_current);
CREATE INDEX idx_parcels_county_apn ON parcels(county_id, apn);
CREATE INDEX idx_parcels_boundary ON parcels USING gist(boundary);
CREATE INDEX idx_parcels_centroid ON parcels USING gist(centroid);
CREATE INDEX idx_properties_state_county ON properties(state_code, county_id);
CREATE INDEX idx_properties_city ON properties(county_id, city);
CREATE INDEX idx_properties_postal_code ON properties(postal_code);
CREATE INDEX idx_properties_type ON properties(property_type);
CREATE INDEX idx_properties_stage ON properties(current_lifecycle_stage);
CREATE INDEX idx_properties_geog ON properties USING gist(geog);
CREATE INDEX idx_properties_geom ON properties USING gist(geom);
CREATE INDEX idx_properties_address_trgm ON properties USING gin(normalized_address gin_trgm_ops);
CREATE INDEX idx_property_addresses_property_current ON property_addresses(property_id, is_current);
CREATE INDEX idx_property_addresses_trgm ON property_addresses USING gin(normalized_address gin_trgm_ops);
CREATE UNIQUE INDEX uq_property_current_site_address ON property_addresses(property_id) WHERE is_current = true AND address_type = 'site';
CREATE INDEX idx_property_physical_history_property_date ON property_physical_history(property_id, effective_date DESC);
CREATE INDEX idx_property_lifecycle_property_date ON property_lifecycle_events(property_id, created_at DESC);
