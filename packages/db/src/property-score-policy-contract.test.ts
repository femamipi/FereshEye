import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationsDir = resolve(__dirname, '../migrations');
const upSql = readFileSync(
  resolve(migrationsDir, '0023_property_score_policy_hardening.up.sql'),
  'utf8',
);
const downSql = readFileSync(
  resolve(migrationsDir, '0023_property_score_policy_hardening.down.sql'),
  'utf8',
);

describe('property score policy hardening', () => {
  it('allows global score reads but only tenant-owned score mutations', () => {
    expect(upSql).toContain('DROP POLICY IF EXISTS property_scores_tenant_isolation');
    expect(upSql).toContain('CREATE POLICY property_scores_select');
    expect(upSql).toContain('tenant_id IS NULL OR tenant_id = app_current_tenant_id()');
    expect(upSql).toContain('CREATE POLICY property_scores_insert');
    expect(upSql).toContain('WITH CHECK (tenant_id = app_current_tenant_id())');
    expect(upSql).toContain('CREATE POLICY property_scores_delete');
  });

  it('restores the prior policy on rollback', () => {
    expect(downSql).toContain('CREATE POLICY property_scores_tenant_isolation');
  });
});
