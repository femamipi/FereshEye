ALTER TABLE audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_actor_identity_check;

DROP POLICY audit_logs_tenant_isolation ON audit_logs;
CREATE POLICY audit_logs_tenant_isolation ON audit_logs
  USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id IS NULL OR tenant_id = app_current_tenant_id());

CREATE FUNCTION resolve_user_identity(identity_issuer text, identity_subject text)
RETURNS TABLE (
  user_id uuid,
  tenant_id uuid,
  email text,
  full_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.user_id, u.tenant_id, u.email, u.full_name
  FROM auth_identities ai
  JOIN users u ON u.user_id = ai.user_id
  JOIN tenants t ON t.tenant_id = u.tenant_id
  WHERE ai.issuer = identity_issuer
    AND ai.subject = identity_subject
    AND u.status = 'active'
    AND t.account_status IN ('active', 'trial')
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION resolve_user_identity(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_user_identity(text, text) TO eagleeye_runtime;
