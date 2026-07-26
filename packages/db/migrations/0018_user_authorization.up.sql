-- Resolve authorization from the same trusted external identity used for tenant resolution.
-- JSONB role documents remain flexible storage, while the API validates every returned grant
-- against its closed permission catalog.
CREATE FUNCTION resolve_user_authorization(identity_issuer text, identity_subject text)
RETURNS TABLE (
  user_id uuid,
  tenant_id uuid,
  email text,
  full_name text,
  role_permissions jsonb[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    u.user_id,
    u.tenant_id,
    u.email,
    u.full_name,
    COALESCE(array_agg(r.permissions) FILTER (WHERE r.role_id IS NOT NULL), ARRAY[]::jsonb[])
  FROM auth_identities ai
  JOIN users u ON u.user_id = ai.user_id
  JOIN tenants t ON t.tenant_id = u.tenant_id
  LEFT JOIN user_roles ur ON ur.user_id = u.user_id
  LEFT JOIN roles r ON r.role_id = ur.role_id AND r.tenant_id = u.tenant_id
  WHERE ai.issuer = identity_issuer
    AND ai.subject = identity_subject
    AND u.status = 'active'
    AND t.account_status IN ('active', 'trial')
  GROUP BY u.user_id, u.tenant_id, u.email, u.full_name
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION resolve_user_authorization(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_user_authorization(text, text) TO eagleeye_runtime;
