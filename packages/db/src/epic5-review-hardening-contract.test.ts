import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(__dirname, '../migrations/0028_epic5_review_hardening.up.sql'),
  'utf8',
);
const rateLimitSql = readFileSync(
  resolve(__dirname, '../migrations/0029_acquisition_rate_limit_function.up.sql'),
  'utf8',
);

describe('Epic 5 review hardening migration', () => {
  it('persists complete source provenance and duplicate counters', () => {
    expect(sql).toContain('ADD COLUMN records_duplicate');
    expect(sql).toContain('ADD COLUMN source_observed_at');
    expect(sql).toContain('ADD COLUMN source_metadata');
    expect(sql).toContain('ADD COLUMN license_snapshot');
  });

  it('adds a distributed source rate gate and recursive secret protection', () => {
    expect(sql).toContain('CREATE TABLE source_acquisition_rate_limits');
    expect(sql).toContain('jsonb_contains_sensitive_key');
    expect(sql).toContain('chk_source_acquisition_no_nested_secrets');
    expect(sql).toContain("base_url !~ '[?#]'");
    expect(rateLimitSql).toContain('SECURITY DEFINER');
    expect(rateLimitSql).toContain('reserve_source_acquisition_rate_slot');
    expect(rateLimitSql).toContain('REVOKE ALL PRIVILEGES ON TABLE source_acquisition_rate_limits');
  });

  it('protects evidence while allowing processing metadata and narrows worker updates', () => {
    expect(sql).toContain('OLD.raw_payload IS DISTINCT FROM NEW.raw_payload');
    expect(sql).not.toContain('OLD.processing_status IS DISTINCT FROM NEW.processing_status');
    expect(sql).toContain('REVOKE UPDATE ON TABLE');
    expect(sql).toContain('GRANT UPDATE (');
  });
});
