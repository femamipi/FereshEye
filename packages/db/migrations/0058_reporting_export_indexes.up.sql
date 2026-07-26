CREATE INDEX idx_leads_tenant_export_cursor
  ON leads(tenant_id, lead_id);

CREATE INDEX idx_deals_tenant_export_cursor
  ON deals(tenant_id, deal_id);
