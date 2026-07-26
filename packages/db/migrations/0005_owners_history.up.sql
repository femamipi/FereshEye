CREATE TABLE owners (
  owner_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  normalized_name text NOT NULL,
  display_name text,
  owner_type text NOT NULL CHECK (owner_type IN ('individual','company','trust','estate','government','bank','nonprofit','unknown')),
  entity_type text,
  mailing_address_id uuid,
  state_of_residence char(2),
  country text,
  is_absentee_owner boolean,
  is_corporate_owner boolean,
  is_trust boolean,
  is_estate boolean,
  portfolio_property_count int CHECK (portfolio_property_count IS NULL OR portfolio_property_count >= 0),
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE owner_addresses (
  owner_address_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners(owner_id) ON DELETE CASCADE,
  raw_address text NOT NULL,
  normalized_address text NOT NULL,
  city text,
  state_code char(2),
  postal_code varchar(20),
  country text,
  geog geography(Point, 4326),
  is_current boolean NOT NULL DEFAULT true,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE owners
  ADD CONSTRAINT fk_owners_mailing_address
  FOREIGN KEY (mailing_address_id) REFERENCES owner_addresses(owner_address_id);

ALTER TABLE properties
  ADD CONSTRAINT fk_properties_current_owner
  FOREIGN KEY (current_owner_id) REFERENCES owners(owner_id);

CREATE TABLE ownership_history (
  ownership_history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  previous_owner_id uuid REFERENCES owners(owner_id),
  new_owner_id uuid NOT NULL REFERENCES owners(owner_id),
  transfer_date date,
  recording_date date,
  sale_price numeric(14,2) CHECK (sale_price IS NULL OR sale_price >= 0),
  deed_type text,
  document_number text,
  book_page text,
  arms_length_flag boolean,
  foreclosure_related_flag boolean,
  quitclaim_flag boolean,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_owners_name_trgm ON owners USING gin(normalized_name gin_trgm_ops);
CREATE INDEX idx_owners_type ON owners(owner_type);
CREATE INDEX idx_owners_absentee ON owners(is_absentee_owner);
CREATE INDEX idx_owner_addresses_owner_current ON owner_addresses(owner_id, is_current);
CREATE INDEX idx_owner_addresses_trgm ON owner_addresses USING gin(normalized_address gin_trgm_ops);
CREATE INDEX idx_owner_addresses_geog ON owner_addresses USING gist(geog);
CREATE INDEX idx_ownership_history_property_date ON ownership_history(property_id, transfer_date DESC);
CREATE INDEX idx_ownership_history_new_owner ON ownership_history(new_owner_id, transfer_date DESC);
CREATE INDEX idx_ownership_history_previous_owner ON ownership_history(previous_owner_id, transfer_date DESC);
CREATE INDEX idx_ownership_history_document ON ownership_history(document_number);
