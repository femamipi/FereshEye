import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationsDir = resolve(__dirname, '../migrations');
const sql = readFileSync(
  resolve(migrationsDir, '0015_operational_security_hardening.up.sql'),
  'utf8',
);

describe('operational security hardening contract', () => {
  it('initializes and observes the property snapshot lifecycle', () => {
    expect(sql).toContain('CREATE TABLE property_snapshot_refreshes');
    expect(sql).toContain('REFRESH MATERIALIZED VIEW current_property_snapshot');
    expect(sql).toContain("'initial', 'succeeded'");
  });

  it('creates bounded monthly partition management with a default-partition drain path', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION ensure_raw_source_record_partitions');
    expect(sql).toContain('months_ahead must be between 0 and 24');
    expect(sql).toContain('LOCK TABLE raw_source_records IN ACCESS EXCLUSIVE MODE');
    expect(sql).toContain('raw_source_records_default');
    expect(sql).toContain('ATTACH PARTITION');
  });

  it('enforces tenant RLS and append-only audit records at the database boundary', () => {
    for (const table of [
      'leads',
      'deals',
      'workflow_tasks',
      'underwriting_scenarios',
      'audit_logs',
    ]) {
      expect(sql).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      expect(sql).toContain(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
    }
    expect(sql).toContain('CREATE TRIGGER audit_logs_append_only');
    expect(sql).toContain('CREATE TRIGGER data_access_logs_append_only');
    expect(sql).toContain("RAISE EXCEPTION 'audit records are append-only'");
  });

  it('defines sensitive-record retention and export controls', () => {
    expect(sql).toContain('CREATE TABLE data_retention_policies');
    expect(sql).toContain("'probate_bankruptcy_and_legal'");
    expect(sql).toContain('export_requires_approval');
  });
});
