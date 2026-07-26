INSERT INTO tenant_data_source_entitlements (
  tenant_data_source_entitlement_id,
  tenant_id,
  data_source_id,
  entitlement_status,
  allowed_uses
)
VALUES (
  '23000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  '13000000-0000-4000-8000-000000000003',
  'active',
  ARRAY['internal_analysis']::text[]
)
ON CONFLICT (tenant_id, data_source_id) DO UPDATE
SET entitlement_status = EXCLUDED.entitlement_status,
    allowed_uses = EXCLUDED.allowed_uses,
    updated_at = now();
