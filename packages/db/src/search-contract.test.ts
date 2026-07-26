import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(process.cwd(), 'migrations/0050_search_projection_outbox.up.sql'),
  'utf8',
);

describe('search projection database contract', () => {
  it('captures every domain table that can change a search document', () => {
    for (const table of [
      'properties',
      'property_scores',
      'risk_assessments',
      'valuations',
      'rent_estimates',
    ]) {
      expect(migration).toContain(`ON ${table}`);
    }
  });

  it('uses skip-locked claims, bounded leases, generations, and sanitized retries', () => {
    expect(migration).toContain('FOR UPDATE SKIP LOCKED');
    expect(migration).toContain('batch_limit > 1000');
    expect(migration).toContain('lease_seconds > 3600');
    expect(migration).toContain('generation = expected_generation');
    expect(migration).toContain("error_code !~ '^[A-Z0-9_]{1,80}$'");
  });

  it('exposes only fixed-search-path functions to a non-login indexer role', () => {
    expect(migration).toContain('CREATE ROLE eagleeye_search_indexer');
    expect(migration).toContain(
      'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
    );
    expect(migration.match(/SET search_path = public, pg_temp/g)?.length).toBeGreaterThanOrEqual(5);
    expect(migration).toContain('REVOKE ALL ON TABLE property_search_outbox FROM PUBLIC');
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION claim_property_search_projections');
  });
});
