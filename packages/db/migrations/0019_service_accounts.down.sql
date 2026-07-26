DROP INDEX IF EXISTS idx_audit_logs_service_account_date;
ALTER TABLE audit_logs DROP COLUMN IF EXISTS service_account_id;
REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE service_accounts FROM eagleeye_runtime;
REVOKE EXECUTE ON FUNCTION resolve_service_account(uuid) FROM eagleeye_runtime;
DROP FUNCTION IF EXISTS resolve_service_account(uuid);
DROP POLICY IF EXISTS service_accounts_tenant_isolation ON service_accounts;
DROP TABLE IF EXISTS service_accounts;
