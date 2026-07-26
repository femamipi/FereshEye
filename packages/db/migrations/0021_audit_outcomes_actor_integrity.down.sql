DROP INDEX IF EXISTS idx_audit_logs_failed_date;

ALTER TABLE audit_logs
  DROP CONSTRAINT audit_logs_tenant_user_fkey,
  DROP CONSTRAINT audit_logs_tenant_service_account_fkey,
  ADD CONSTRAINT audit_logs_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(user_id),
  ADD CONSTRAINT audit_logs_service_account_id_fkey
    FOREIGN KEY (service_account_id) REFERENCES service_accounts(service_account_id),
  DROP CONSTRAINT audit_logs_outcome_check,
  DROP COLUMN outcome;

ALTER TABLE service_accounts
  DROP CONSTRAINT service_accounts_tenant_account_key;

ALTER TABLE users
  DROP CONSTRAINT users_tenant_user_key;
