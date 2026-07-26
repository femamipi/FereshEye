import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationsDir = resolve(__dirname, '../migrations');
const upSql = readFileSync(resolve(migrationsDir, '0017_auth_identities.up.sql'), 'utf8');
const downSql = readFileSync(resolve(migrationsDir, '0017_auth_identities.down.sql'), 'utf8');
const authorizationUpSql = readFileSync(
  resolve(migrationsDir, '0018_user_authorization.up.sql'),
  'utf8',
);
const authorizationDownSql = readFileSync(
  resolve(migrationsDir, '0018_user_authorization.down.sql'),
  'utf8',
);
const serviceAccountUpSql = readFileSync(
  resolve(migrationsDir, '0019_service_accounts.up.sql'),
  'utf8',
);
const serviceAccountDownSql = readFileSync(
  resolve(migrationsDir, '0019_service_accounts.down.sql'),
  'utf8',
);
const hardeningUpSql = readFileSync(
  resolve(migrationsDir, '0020_auth_security_hardening.up.sql'),
  'utf8',
);
const hardeningDownSql = readFileSync(
  resolve(migrationsDir, '0020_auth_security_hardening.down.sql'),
  'utf8',
);
const auditIntegrityUpSql = readFileSync(
  resolve(migrationsDir, '0021_audit_outcomes_actor_integrity.up.sql'),
  'utf8',
);
const auditIntegrityDownSql = readFileSync(
  resolve(migrationsDir, '0021_audit_outcomes_actor_integrity.down.sql'),
  'utf8',
);

describe('authentication identity schema contract', () => {
  it('stores external identities without password credentials', () => {
    expect(upSql).toContain('CREATE TABLE auth_identities');
    expect(upSql).toContain('UNIQUE (issuer, subject)');
    expect(upSql).toContain('REFERENCES users(user_id) ON DELETE CASCADE');
    expect(upSql).not.toMatch(/password|refresh_token|access_token/i);
  });

  it('uses a minimal privileged resolver before tenant context is established', () => {
    expect(upSql).toContain('CREATE FUNCTION resolve_user_identity');
    expect(upSql).toContain('SECURITY DEFINER');
    expect(upSql).toContain('SET search_path = public, pg_temp');
    expect(upSql).toContain('REVOKE ALL ON FUNCTION resolve_user_identity');
    expect(upSql).toContain("u.status = 'active'");
    expect(upSql).toContain("t.account_status IN ('active', 'trial')");
  });

  it('enforces tenant RLS for identity management and has a reversible migration', () => {
    expect(upSql).toContain('ALTER TABLE auth_identities FORCE ROW LEVEL SECURITY');
    expect(upSql).toContain('CREATE POLICY auth_identities_tenant_isolation');
    expect(downSql).toContain('DROP FUNCTION IF EXISTS resolve_user_identity');
    expect(downSql).toContain('DROP TABLE IF EXISTS auth_identities');
  });
});

describe('user authorization schema contract', () => {
  it('resolves tenant roles through the trusted identity mapping', () => {
    expect(authorizationUpSql).toContain('CREATE FUNCTION resolve_user_authorization');
    expect(authorizationUpSql).toContain('LEFT JOIN user_roles');
    expect(authorizationUpSql).toContain('LEFT JOIN roles');
    expect(authorizationUpSql).toContain('r.tenant_id = u.tenant_id');
    expect(authorizationUpSql).toContain('SECURITY DEFINER');
    expect(authorizationUpSql).toContain('REVOKE ALL ON FUNCTION');
  });

  it('has a reversible authorization function migration', () => {
    expect(authorizationDownSql).toContain('DROP FUNCTION IF EXISTS resolve_user_authorization');
  });
});

describe('service account schema contract', () => {
  it('stores only fixed-length credential hashes with status and expiry controls', () => {
    expect(serviceAccountUpSql).toContain('CREATE TABLE service_accounts');
    expect(serviceAccountUpSql).toContain('credential_hash bytea NOT NULL');
    expect(serviceAccountUpSql).toContain('octet_length(credential_hash) = 32');
    expect(serviceAccountUpSql).toContain("status IN ('active', 'revoked')");
    expect(serviceAccountUpSql).toContain('expires_at');
    expect(serviceAccountUpSql).not.toMatch(/credential_plaintext|secret_value/i);
  });

  it('enforces tenant isolation and resolves only active unexpired accounts', () => {
    expect(serviceAccountUpSql).toContain('FORCE ROW LEVEL SECURITY');
    expect(serviceAccountUpSql).toContain('service_accounts_tenant_isolation');
    expect(serviceAccountUpSql).toContain('CREATE FUNCTION resolve_service_account');
    expect(serviceAccountUpSql).toContain("sa.status = 'active'");
    expect(serviceAccountUpSql).toContain('sa.expires_at > now()');
    expect(serviceAccountUpSql).toContain('REVOKE ALL ON FUNCTION resolve_service_account');
  });

  it('links service actors to immutable audit rows and reverses cleanly', () => {
    expect(serviceAccountUpSql).toContain('ADD COLUMN service_account_id');
    expect(serviceAccountUpSql).toContain('REFERENCES service_accounts(service_account_id)');
    expect(serviceAccountDownSql).toContain('ALTER TABLE audit_logs DROP COLUMN');
    expect(serviceAccountDownSql).toContain('DROP TABLE IF EXISTS service_accounts');
  });
});

describe('authentication security hardening contract', () => {
  it('removes the superseded resolver and strictly tenant-scopes runtime audit access', () => {
    expect(hardeningUpSql).toContain('REVOKE EXECUTE ON FUNCTION resolve_user_identity');
    expect(hardeningUpSql).toContain('DROP FUNCTION resolve_user_identity');
    expect(hardeningUpSql).toContain('USING (tenant_id = app_current_tenant_id())');
    expect(hardeningUpSql).not.toContain(
      'USING (tenant_id IS NULL OR tenant_id = app_current_tenant_id())',
    );
  });

  it('enforces consistent user and service actor identifiers and remains reversible', () => {
    expect(hardeningUpSql).toContain('audit_logs_actor_identity_check');
    expect(hardeningUpSql).toContain("actor_type = 'service_account'");
    expect(hardeningDownSql).toContain('CREATE FUNCTION resolve_user_identity');
    expect(hardeningDownSql).toContain('DROP CONSTRAINT IF EXISTS');
  });
});

describe('audit outcome and actor integrity contract', () => {
  it('records explicit outcomes and enforces actor membership in the audit tenant', () => {
    expect(auditIntegrityUpSql).toContain(
      "outcome IN ('recorded', 'attempted', 'succeeded', 'failed')",
    );
    expect(auditIntegrityUpSql).toContain('FOREIGN KEY (tenant_id, user_id)');
    expect(auditIntegrityUpSql).toContain('FOREIGN KEY (tenant_id, service_account_id)');
    expect(auditIntegrityUpSql).toContain('cannot enforce audit actor integrity');
  });

  it('provides a reversible migration for the new audit constraints', () => {
    expect(auditIntegrityDownSql).toContain('DROP COLUMN outcome');
    expect(auditIntegrityDownSql).toContain('audit_logs_user_id_fkey');
    expect(auditIntegrityDownSql).toContain('audit_logs_service_account_id_fkey');
  });
});
