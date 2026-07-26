CREATE TABLE auth_identities (
  auth_identity_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  issuer text NOT NULL,
  subject text NOT NULL,
  last_authenticated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject),
  UNIQUE (user_id, issuer)
);

CREATE INDEX idx_auth_identities_user ON auth_identities(user_id);

ALTER TABLE auth_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_identities FORCE ROW LEVEL SECURITY;

CREATE POLICY auth_identities_tenant_isolation ON auth_identities
  USING (
    EXISTS (
      SELECT 1
      FROM users u
      WHERE u.user_id = auth_identities.user_id
        AND u.tenant_id = app_current_tenant_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM users u
      WHERE u.user_id = auth_identities.user_id
        AND u.tenant_id = app_current_tenant_id()
    )
  );

-- Authentication happens before tenant context exists. This function performs only the
-- identity lookup and returns the minimum active account context required to establish RLS.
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

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE auth_identities TO eagleeye_runtime;
