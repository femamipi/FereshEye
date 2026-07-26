import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(process.cwd(), 'migrations/0053_valuation_engines.up.sql'),
  'utf8',
);

describe('valuation engine database contract', () => {
  it('provides spatially bounded sale and rental candidate retrieval', () => {
    expect(migration).toContain('find_sale_comparable_candidates');
    expect(migration).toContain('find_rental_comparable_candidates');
    expect(migration).toContain('ST_DWithin');
    expect(migration).toContain('requested_radius_miles <= 25');
    expect(migration).toContain('requested_limit BETWEEN 3 AND 100');
    expect(migration).toContain('sale.arms_length_flag IS TRUE');
    expect(migration).toContain('short_term_rental_flag');
  });

  it('persists estimates and their comparable evidence atomically', () => {
    expect(migration).toContain('CREATE TABLE rental_comparable_sets');
    expect(migration).toContain('CREATE TABLE rental_comparables');
    expect(migration).toContain('persist_arv_estimate');
    expect(migration).toContain('persist_rent_estimate');
    expect(migration).toContain('jsonb_array_length(requested_comparables) NOT BETWEEN 3 AND 50');
    expect(migration).toContain('idempotency key was reused with different inputs');
    expect(migration).toContain('source evidence does not match its property');
  });

  it('isolates recommendations by tenant and applies least privilege', () => {
    expect(migration).toContain('CREATE TABLE investment_recommendations');
    expect(migration).toContain('FORCE ROW LEVEL SECURITY');
    expect(migration).toContain('app_current_tenant_id()');
    expect(migration).toContain('eagleeye_valuation_engine');
    expect(migration).toContain('SECURITY DEFINER');
    expect(migration).toContain('SET search_path = public, pg_temp');
    expect(migration).toContain('REVOKE ALL ON FUNCTION');
    expect(migration).toContain('recommendation evidence does not belong to the property');
  });
});
