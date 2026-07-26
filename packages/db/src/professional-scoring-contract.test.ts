import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(process.cwd(), 'migrations/0055_professional_investment_scoring.up.sql'),
  'utf8',
);

describe('professional investment scoring database contract', () => {
  it('governs immutable factor catalogs with at least 100 factors', () => {
    expect(migration).toContain('CREATE TABLE score_profile_versions');
    expect(migration).toContain('jsonb_array_length(factor_catalog) >= 100');
    expect(migration).toContain('definition_sha256');
    expect(migration).toContain('uq_score_profile_versions_active');
    expect(migration).toContain('register_score_profile_version');
    expect(migration).toContain('activate_score_profile_version');
    expect(migration).toContain('invalid or duplicate scoring factor definition');
    expect(migration).toContain('score profile version definitions are immutable');
  });

  it('persists competition, trend, score, confidence, explanation and factor lineage', () => {
    expect(migration).toContain('CREATE TABLE competition_predictions');
    expect(migration).toContain('CREATE TABLE market_trend_predictions');
    expect(migration).toContain('ADD COLUMN factor_snapshot jsonb');
    expect(migration).toContain('persist_property_intelligence_score');
    expect(migration).toContain('score idempotency key was reused with different inputs');
    expect(migration).toContain('competition idempotency key was reused with different inputs');
    expect(migration).toContain('market trend idempotency key was reused with different inputs');
    expect(migration).toContain('requested_evidence_as_of > now()');
  });

  it('uses tenant isolation and a least-privileged scoring role', () => {
    expect(migration).toContain('FORCE ROW LEVEL SECURITY');
    expect(migration).toContain('app_current_tenant_id()');
    expect(migration).toContain('eagleeye_scoring_engine');
    expect(migration).toContain('SECURITY DEFINER');
    expect(migration).toContain('SET search_path = public, pg_temp');
    expect(migration).toContain('REVOKE ALL ON FUNCTION');
  });
});
