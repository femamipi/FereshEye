CREATE TABLE listing_sources (
  listing_source_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_source_id uuid NOT NULL REFERENCES data_sources(data_source_id),
  source_name text NOT NULL,
  source_category text NOT NULL,
  license_terms jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mls_listings (
  mls_listing_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  listing_source_id uuid REFERENCES listing_sources(listing_source_id),
  mls_number text,
  listing_status text NOT NULL CHECK (listing_status IN ('active','pending','sold','expired','withdrawn','cancelled','coming_soon','off_market','unknown')),
  property_type text,
  list_price numeric(14,2) CHECK (list_price IS NULL OR list_price >= 0),
  original_list_price numeric(14,2) CHECK (original_list_price IS NULL OR original_list_price >= 0),
  close_price numeric(14,2) CHECK (close_price IS NULL OR close_price >= 0),
  listing_date date,
  pending_date date,
  close_date date,
  expiration_date date,
  withdrawn_date date,
  days_on_market int CHECK (days_on_market IS NULL OR days_on_market >= 0),
  cumulative_days_on_market int CHECK (cumulative_days_on_market IS NULL OR cumulative_days_on_market >= 0),
  agent_name text,
  agent_license_number text,
  brokerage_name text,
  listing_remarks text,
  private_remarks_allowed boolean NOT NULL DEFAULT false,
  source_url text,
  raw_listing_payload jsonb,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mls_price_history (
  price_history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mls_listing_id uuid NOT NULL REFERENCES mls_listings(mls_listing_id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  change_date timestamptz NOT NULL,
  previous_price numeric(14,2),
  new_price numeric(14,2) NOT NULL CHECK (new_price >= 0),
  price_change_amount numeric(14,2),
  price_change_pct numeric(8,4),
  event_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listing_status_history (
  listing_status_history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mls_listing_id uuid NOT NULL REFERENCES mls_listings(mls_listing_id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  previous_status text,
  new_status text NOT NULL,
  status_changed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_sales (
  sale_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  state_id uuid REFERENCES states(state_id),
  county_id uuid REFERENCES counties(county_id),
  postal_code varchar(20),
  property_type text,
  building_sqft int,
  bedrooms numeric(5,2),
  bathrooms numeric(5,2),
  geom geometry(Point, 4326),
  sale_date date,
  recording_date date,
  sale_price numeric(14,2) CHECK (sale_price IS NULL OR sale_price >= 0),
  price_per_sqft numeric(12,2),
  buyer_owner_id uuid REFERENCES owners(owner_id),
  seller_owner_id uuid REFERENCES owners(owner_id),
  deed_type text,
  financing_type text,
  arms_length_flag boolean,
  distressed_sale_flag boolean,
  foreclosure_related_flag boolean,
  document_number text,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rental_listings (
  rental_listing_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  listed_date date,
  removed_date date,
  listing_status text,
  monthly_rent numeric(14,2) CHECK (monthly_rent IS NULL OR monthly_rent >= 0),
  deposit_amount numeric(14,2),
  bedrooms numeric(5,2),
  bathrooms numeric(5,2),
  furnished_flag boolean,
  short_term_rental_flag boolean,
  days_on_market int,
  listing_url text,
  description text,
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rental_performance_history (
  rental_performance_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id),
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  gross_rent_collected numeric(14,2),
  vacancy_days int,
  operating_expenses numeric(14,2),
  noi numeric(14,2),
  capex numeric(14,2),
  management_fees numeric(14,2),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_listing_sources_category ON listing_sources(source_category);
CREATE INDEX idx_mls_listings_property_date ON mls_listings(property_id, listing_date DESC);
CREATE INDEX idx_mls_listings_number ON mls_listings(mls_number);
CREATE INDEX idx_mls_listings_status_date ON mls_listings(listing_status, listing_date DESC);
CREATE INDEX idx_mls_listings_price ON mls_listings(list_price);
CREATE INDEX idx_mls_listings_remarks ON mls_listings USING gin(listing_remarks gin_trgm_ops);
CREATE INDEX idx_mls_listings_payload ON mls_listings USING gin(raw_listing_payload jsonb_path_ops);
CREATE INDEX idx_mls_price_history_property_date ON mls_price_history(property_id, change_date DESC);
CREATE INDEX idx_listing_status_history_property_date ON listing_status_history(property_id, status_changed_at DESC);
CREATE INDEX idx_property_sales_property_date ON property_sales(property_id, sale_date DESC);
CREATE INDEX idx_property_sales_county_date ON property_sales(county_id, sale_date DESC);
CREATE INDEX idx_property_sales_price ON property_sales(sale_price);
CREATE INDEX idx_property_sales_geom ON property_sales USING gist(geom);
CREATE INDEX idx_rental_listings_property_date ON rental_listings(property_id, listed_date DESC);
CREATE INDEX idx_rental_listings_rent ON rental_listings(monthly_rent);
CREATE INDEX idx_rental_performance_tenant_property ON rental_performance_history(tenant_id, property_id, period_start DESC);
