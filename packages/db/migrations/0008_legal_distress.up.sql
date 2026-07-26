CREATE TABLE legal_events (
  legal_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  event_type text NOT NULL,
  jurisdiction text,
  filing_date date,
  recording_date date,
  case_number text,
  document_number text,
  parties jsonb,
  event_status text,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE code_violations (
  code_violation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  jurisdiction text,
  violation_number text,
  violation_type text NOT NULL,
  description text,
  severity text,
  status text NOT NULL,
  opened_date date,
  closed_date date,
  fine_amount numeric(14,2),
  lien_flag boolean,
  inspector_notes text,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE probate_cases (
  probate_case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  county_id uuid NOT NULL REFERENCES counties(county_id),
  case_number text,
  case_type text NOT NULL,
  filing_date date,
  case_status text,
  decedent_name text,
  estate_representative_name text,
  court_name text,
  source_url text,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_probate_links (
  property_probate_link_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  probate_case_id uuid NOT NULL REFERENCES probate_cases(probate_case_id) ON DELETE CASCADE,
  link_type text NOT NULL,
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  evidence jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, probate_case_id)
);

CREATE TABLE bankruptcy_cases (
  bankruptcy_case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_district text,
  case_number text,
  chapter text,
  filing_date date,
  discharge_date date,
  dismissal_date date,
  case_status text,
  debtor_name text,
  debtor_owner_id uuid REFERENCES owners(owner_id),
  data_source_id uuid REFERENCES data_sources(data_source_id),
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_bankruptcy_links (
  property_bankruptcy_link_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  bankruptcy_case_id uuid NOT NULL REFERENCES bankruptcy_cases(bankruptcy_case_id) ON DELETE CASCADE,
  link_type text NOT NULL,
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  evidence jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, bankruptcy_case_id)
);

CREATE TABLE vacancy_indicators (
  vacancy_indicator_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  indicator_type text NOT NULL,
  indicator_date date NOT NULL,
  status text,
  confidence_score numeric(5,4) CHECK (confidence_score IS NULL OR confidence_score BETWEEN 0 AND 1),
  evidence jsonb,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_legal_events_property_date ON legal_events(property_id, filing_date DESC);
CREATE INDEX idx_code_violations_property_opened ON code_violations(property_id, opened_date DESC);
CREATE INDEX idx_code_violations_open ON code_violations(property_id) WHERE status IN ('open','active');
CREATE INDEX idx_code_violations_description ON code_violations USING gin(description gin_trgm_ops);
CREATE INDEX idx_probate_cases_county_filing ON probate_cases(county_id, filing_date DESC);
CREATE INDEX idx_probate_cases_decedent ON probate_cases USING gin(decedent_name gin_trgm_ops);
CREATE INDEX idx_property_probate_links_property ON property_probate_links(property_id);
CREATE INDEX idx_bankruptcy_cases_filing ON bankruptcy_cases(filing_date DESC);
CREATE INDEX idx_bankruptcy_cases_debtor ON bankruptcy_cases USING gin(debtor_name gin_trgm_ops);
CREATE INDEX idx_property_bankruptcy_links_property ON property_bankruptcy_links(property_id);
CREATE INDEX idx_vacancy_indicators_property_date ON vacancy_indicators(property_id, indicator_date DESC);
CREATE INDEX idx_vacancy_indicators_type_date ON vacancy_indicators(indicator_type, indicator_date DESC);
