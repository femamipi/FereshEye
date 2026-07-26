CREATE TABLE leads (
  lead_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  assigned_to_user_id uuid REFERENCES users(user_id),
  lead_status text NOT NULL,
  priority text,
  current_score numeric(6,3),
  source_reason text,
  discovered_at timestamptz NOT NULL DEFAULT now(),
  last_reviewed_at timestamptz,
  dismissed_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, property_id)
);

CREATE TABLE deals (
  deal_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  lead_id uuid NOT NULL REFERENCES leads(lead_id),
  property_id uuid NOT NULL REFERENCES properties(property_id),
  deal_stage text NOT NULL,
  target_offer_price numeric(14,2),
  approved_offer_price numeric(14,2),
  submitted_offer_price numeric(14,2),
  accepted_price numeric(14,2),
  closing_date date,
  acquisition_status text,
  owner_user_id uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE renovation_projects
  ADD CONSTRAINT fk_renovation_projects_deal
  FOREIGN KEY (deal_id) REFERENCES deals(deal_id);

CREATE TABLE workflow_tasks (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  deal_id uuid REFERENCES deals(deal_id),
  property_id uuid REFERENCES properties(property_id),
  assigned_to_user_id uuid REFERENCES users(user_id),
  task_type text,
  title text NOT NULL,
  description text,
  status text NOT NULL,
  priority text,
  due_at timestamptz,
  completed_at timestamptz CHECK (completed_at IS NULL OR completed_at >= created_at),
  created_by_user_id uuid NOT NULL REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_images (
  image_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  data_source_id uuid REFERENCES data_sources(data_source_id),
  uploaded_by_user_id uuid REFERENCES users(user_id),
  image_type text NOT NULL,
  image_uri text NOT NULL,
  thumbnail_uri text,
  source_url text,
  captured_at timestamptz,
  uploaded_at timestamptz,
  latitude numeric(10,7),
  longitude numeric(10,7),
  geom geometry(Point, 4326),
  width_px int,
  height_px int,
  file_size_bytes bigint,
  content_hash text,
  license_type text,
  usage_restrictions jsonb,
  image_quality_score numeric(5,4),
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vision_findings (
  vision_finding_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  image_id uuid NOT NULL REFERENCES property_images(image_id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  model_version_id uuid NOT NULL REFERENCES ml_model_versions(model_version_id),
  finding_type text NOT NULL,
  severity text,
  confidence_score numeric(5,4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  bounding_box jsonb,
  segmentation_geometry geometry(Geometry, 4326),
  explanation text,
  human_verified boolean NOT NULL DEFAULT false,
  verified_by_user_id uuid REFERENCES users(user_id),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_documents (
  document_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(property_id) ON DELETE CASCADE,
  deal_id uuid REFERENCES deals(deal_id),
  data_source_id uuid REFERENCES data_sources(data_source_id),
  uploaded_by_user_id uuid REFERENCES users(user_id),
  document_type text NOT NULL,
  title text,
  file_uri text NOT NULL,
  extracted_text_uri text,
  source_url text,
  document_date date,
  content_hash text,
  license_type text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE document_extractions (
  extraction_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES property_documents(document_id) ON DELETE CASCADE,
  model_version_id uuid REFERENCES ml_model_versions(model_version_id),
  extraction_type text NOT NULL,
  extracted_entities jsonb,
  extracted_text text,
  confidence_score numeric(5,4),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_leads_tenant_status_score ON leads(tenant_id, lead_status, current_score DESC);
CREATE INDEX idx_deals_tenant_stage ON deals(tenant_id, deal_stage);
CREATE INDEX idx_workflow_tasks_assignee ON workflow_tasks(assigned_to_user_id, status, due_at);
CREATE INDEX idx_property_images_property_date ON property_images(property_id, captured_at DESC);
CREATE INDEX idx_property_images_geom ON property_images USING gist(geom);
CREATE INDEX idx_vision_findings_property_date ON vision_findings(property_id, created_at DESC);
CREATE INDEX idx_vision_findings_geometry ON vision_findings USING gist(segmentation_geometry);
CREATE INDEX idx_property_documents_property_date ON property_documents(property_id, created_at DESC);
CREATE INDEX idx_document_extractions_entities ON document_extractions USING gin(extracted_entities jsonb_path_ops);
CREATE INDEX idx_document_extractions_text ON document_extractions USING gin(extracted_text gin_trgm_ops);
