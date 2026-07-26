import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = fs.readFileSync(
  path.resolve(
    import.meta.dirname,
    '../migrations/0041_normalization_integrity_and_batching.up.sql',
  ),
  'utf8',
);

describe('normalization integrity migration', () => {
  it('derives immutable lineage and validates profile/source coherence', () => {
    expect(migration).toContain('normalized record lineage does not match immutable raw data');
    expect(migration).toContain('normalization profile lineage is invalid or inactive');
    expect(migration).toContain('fk_normalization_runs_job_source');
  });

  it('serializes canonical identity creation and records state history', () => {
    expect(migration).toContain('pg_advisory_xact_lock');
    expect(migration).toContain('INSERT INTO ownership_history');
    expect(migration).toContain('INSERT INTO property_physical_history');
    expect(migration).toContain('canonical_physical_observed_at');
  });

  it('exposes only bounded role-checked batch functions', () => {
    expect(migration).toContain('jsonb_array_length(requested_records) > 1000');
    expect(migration).toContain('jsonb_array_length(requested_items) > 1000');
    expect(migration).toContain('jsonb_array_length(requested_failures) > 1000');
    expect(migration).toContain("pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER')");
    expect(migration).toContain('REVOKE ALL ON FUNCTION');
  });
});
