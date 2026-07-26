-- The authorization resolver supersedes the identity-only bootstrap function.
REVOKE EXECUTE ON FUNCTION resolve_user_identity(text, text) FROM eagleeye_runtime;
DROP FUNCTION resolve_user_identity(text, text);

-- Runtime actors may access only tenant-bound audit records. Global system audit rows remain
-- available to privileged compliance tooling and are not visible through the application role.
DROP POLICY audit_logs_tenant_isolation ON audit_logs;
CREATE POLICY audit_logs_tenant_isolation ON audit_logs
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_actor_identity_check
  CHECK (
    (
      actor_type = 'user'
      AND tenant_id IS NOT NULL
      AND user_id IS NOT NULL
      AND service_account_id IS NULL
    )
    OR (
      actor_type = 'service_account'
      AND tenant_id IS NOT NULL
      AND user_id IS NULL
      AND service_account_id IS NOT NULL
    )
    OR (
      actor_type NOT IN ('user', 'service_account')
      AND user_id IS NULL
      AND service_account_id IS NULL
    )
  );
