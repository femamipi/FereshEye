CREATE TABLE audit_logs (
  audit_log_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(tenant_id),
  user_id uuid REFERENCES users(user_id),
  actor_type text NOT NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid,
  property_id uuid REFERENCES properties(property_id),
  before_state jsonb,
  after_state jsonb,
  request_id text,
  ip_address inet,
  user_agent text,
  compliance_relevant boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE data_access_logs (
  data_access_log_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  user_id uuid NOT NULL REFERENCES users(user_id),
  property_id uuid REFERENCES properties(property_id),
  data_source_id uuid REFERENCES data_sources(data_source_id),
  accessed_resource_type text NOT NULL,
  accessed_resource_id uuid,
  access_purpose text,
  export_flag boolean NOT NULL DEFAULT false,
  accessed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_tenant_date ON audit_logs(tenant_id, created_at DESC);
CREATE INDEX idx_audit_logs_user_date ON audit_logs(user_id, created_at DESC);
CREATE INDEX idx_audit_logs_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX idx_audit_logs_property_date ON audit_logs(property_id, created_at DESC);
CREATE INDEX idx_audit_logs_compliance ON audit_logs(created_at DESC) WHERE compliance_relevant = true;
CREATE INDEX idx_audit_logs_before ON audit_logs USING gin(before_state jsonb_path_ops);
CREATE INDEX idx_audit_logs_after ON audit_logs USING gin(after_state jsonb_path_ops);
CREATE INDEX idx_data_access_logs_tenant_date ON data_access_logs(tenant_id, accessed_at DESC);
CREATE INDEX idx_data_access_logs_user_date ON data_access_logs(user_id, accessed_at DESC);
CREATE INDEX idx_data_access_logs_property_date ON data_access_logs(property_id, accessed_at DESC);
CREATE INDEX idx_data_access_logs_exports ON data_access_logs(accessed_at DESC) WHERE export_flag = true;
