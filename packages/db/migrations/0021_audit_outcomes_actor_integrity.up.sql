DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM audit_logs audit
    JOIN users app_user ON app_user.user_id = audit.user_id
    WHERE audit.tenant_id IS DISTINCT FROM app_user.tenant_id
  ) THEN
    RAISE EXCEPTION 'cannot enforce audit actor integrity: a user audit row belongs to another tenant';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM audit_logs audit
    JOIN service_accounts account
      ON account.service_account_id = audit.service_account_id
    WHERE audit.tenant_id IS DISTINCT FROM account.tenant_id
  ) THEN
    RAISE EXCEPTION 'cannot enforce audit actor integrity: a service audit row belongs to another tenant';
  END IF;
END;
$$;

ALTER TABLE users
  ADD CONSTRAINT users_tenant_user_key UNIQUE (tenant_id, user_id);

ALTER TABLE service_accounts
  ADD CONSTRAINT service_accounts_tenant_account_key
  UNIQUE (tenant_id, service_account_id);

ALTER TABLE audit_logs
  ADD COLUMN outcome text NOT NULL DEFAULT 'recorded',
  ADD CONSTRAINT audit_logs_outcome_check
    CHECK (outcome IN ('recorded', 'attempted', 'succeeded', 'failed'));

ALTER TABLE audit_logs
  ALTER COLUMN outcome SET DEFAULT 'attempted',
  DROP CONSTRAINT audit_logs_user_id_fkey,
  DROP CONSTRAINT audit_logs_service_account_id_fkey,
  ADD CONSTRAINT audit_logs_tenant_user_fkey
    FOREIGN KEY (tenant_id, user_id)
    REFERENCES users(tenant_id, user_id),
  ADD CONSTRAINT audit_logs_tenant_service_account_fkey
    FOREIGN KEY (tenant_id, service_account_id)
    REFERENCES service_accounts(tenant_id, service_account_id);

CREATE INDEX idx_audit_logs_failed_date
  ON audit_logs(created_at DESC)
  WHERE outcome = 'failed';
