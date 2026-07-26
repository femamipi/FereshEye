CREATE TABLE tax_assessments (
  tax_assessment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  parcel_id uuid REFERENCES parcels(parcel_id),
  tax_year int NOT NULL,
  assessed_land_value numeric(14,2),
  assessed_improvement_value numeric(14,2),
  assessed_total_value numeric(14,2),
  market_land_value numeric(14,2),
  market_improvement_value numeric(14,2),
  market_total_value numeric(14,2),
  exemption_amount numeric(14,2),
  exemption_type text,
  assessment_status text,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, tax_year, data_source_id)
);

CREATE TABLE tax_bills (
  tax_bill_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  tax_year int NOT NULL,
  bill_number text,
  tax_amount numeric(14,2),
  amount_paid numeric(14,2),
  amount_due numeric(14,2),
  delinquent_amount numeric(14,2),
  due_date date,
  paid_date date,
  delinquency_status text,
  penalty_amount numeric(14,2),
  interest_amount numeric(14,2),
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tax_delinquency_events (
  tax_delinquency_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  tax_bill_id uuid REFERENCES tax_bills(tax_bill_id),
  event_type text NOT NULL,
  event_date date NOT NULL,
  delinquent_amount numeric(14,2),
  redemption_deadline date,
  tax_sale_date date,
  status text NOT NULL,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auction_events (
  auction_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  auction_source_id uuid REFERENCES data_sources(data_source_id),
  auction_type text NOT NULL CHECK (auction_type IN ('foreclosure','tax_sale','sheriff_sale','trustee_sale','reo','estate','private','other')),
  auction_status text NOT NULL CHECK (auction_status IN ('scheduled','postponed','cancelled','completed','sold','no_sale','unknown')),
  auction_date date,
  auction_time time,
  location text,
  opening_bid numeric(14,2),
  reserve_price numeric(14,2),
  final_bid numeric(14,2),
  winning_bidder_type text,
  trustee_name text,
  case_number text,
  document_number text,
  terms text,
  source_url text,
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auction_status_history (
  auction_status_history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_event_id uuid NOT NULL REFERENCES auction_events(auction_event_id) ON DELETE CASCADE,
  previous_status text,
  new_status text NOT NULL,
  status_changed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE foreclosure_events (
  foreclosure_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  owner_id uuid REFERENCES owners(owner_id),
  event_type text NOT NULL,
  event_status text NOT NULL,
  event_date date NOT NULL,
  recording_date date,
  case_number text,
  document_number text,
  trustee_name text,
  lender_name text,
  unpaid_balance numeric(14,2),
  default_amount numeric(14,2),
  auction_date date,
  reinstatement_deadline date,
  source_url text,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_tax_assessments_property_year ON tax_assessments(property_id, tax_year DESC);
CREATE INDEX idx_tax_bills_property_year ON tax_bills(property_id, tax_year DESC);
CREATE INDEX idx_tax_bills_delinquency ON tax_bills(delinquency_status);
CREATE INDEX idx_tax_bills_delinquent_amount ON tax_bills(delinquent_amount DESC) WHERE delinquent_amount > 0;
CREATE INDEX idx_tax_delinquency_property_date ON tax_delinquency_events(property_id, event_date DESC);
CREATE INDEX idx_tax_delinquency_status_date ON tax_delinquency_events(status, event_date DESC);
CREATE INDEX idx_auction_events_property_date ON auction_events(property_id, auction_date DESC);
CREATE INDEX idx_auction_events_type_status ON auction_events(auction_type, auction_status);
CREATE INDEX idx_auction_events_payload ON auction_events USING gin(raw_payload jsonb_path_ops);
CREATE INDEX idx_foreclosure_events_property_date ON foreclosure_events(property_id, event_date DESC);
CREATE INDEX idx_foreclosure_events_type_status ON foreclosure_events(event_type, event_status);
CREATE INDEX idx_foreclosure_events_active ON foreclosure_events(property_id) WHERE event_status IN ('active','scheduled','pending');
