REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE auth_identities FROM eagleeye_runtime;
REVOKE EXECUTE ON FUNCTION resolve_user_identity(text, text) FROM eagleeye_runtime;
DROP FUNCTION IF EXISTS resolve_user_identity(text, text);
DROP POLICY IF EXISTS auth_identities_tenant_isolation ON auth_identities;
DROP TABLE IF EXISTS auth_identities;
