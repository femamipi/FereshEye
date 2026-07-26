CREATE TABLE service_accounts (
  service_account_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id),
  account_name text NOT NULL,
  credential_hash bytea NOT NULL CHECK (octet_length(credential_hash) = 32),
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(permissions) = 'object'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz,
  UNIQUE (tenant_id, account_name)
);

CREATE INDEX idx_service_accounts_tenant_status
  ON service_accounts(tenant_id, status);
CREATE INDEX idx_service_accounts_expiry
  ON service_accounts(expires_at)
  WHERE status = 'active' AND expires_at IS NOT NULL;

ALTER TABLE service_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_accounts FORCE ROW LEVEL SECURITY;

CREATE POLICY service_accounts_tenant_isolation ON service_accounts
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- The account UUID is a non-secret lookup key embedded in the opaque credential. Only active,
-- unexpired accounts in active tenants are returned. The API performs constant-time hash checks.
CREATE FUNCTION resolve_service_account(requested_service_account_id uuid)
RETURNS TABLE (
  service_account_id uuid,
  tenant_id uuid,
  account_name text,
  credential_hash bytea,
  permissions jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    sa.service_account_id,
    sa.tenant_id,
    sa.account_name,
    sa.credential_hash,
    sa.permissions
  FROM service_accounts sa
  JOIN tenants t ON t.tenant_id = sa.tenant_id
  WHERE sa.service_account_id = requested_service_account_id
    AND sa.status = 'active'
    AND (sa.expires_at IS NULL OR sa.expires_at > now())
    AND t.account_status IN ('active', 'trial')
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION resolve_service_account(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_service_account(uuid) TO eagleeye_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE service_accounts TO eagleeye_runtime;

ALTER TABLE audit_logs
  ADD COLUMN service_account_id uuid REFERENCES service_accounts(service_account_id);

CREATE INDEX idx_audit_logs_service_account_date
  ON audit_logs(service_account_id, created_at DESC)
  WHERE service_account_id IS NOT NULL;
