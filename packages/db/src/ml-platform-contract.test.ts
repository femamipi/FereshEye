import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(process.cwd(), 'migrations/0052_ml_platform_foundation.up.sql'),
  'utf8',
);

describe('ML platform database contract', () => {
  it('governs feature sets, training, evaluations, deployments, feedback, and monitoring', () => {
    for (const table of [
      'ml_feature_sets',
      'ml_training_runs',
      'ml_model_evaluations',
      'ml_model_deployments',
      'ml_prediction_feedback',
      'ml_model_monitoring_metrics',
    ]) {
      expect(migration).toContain(`CREATE TABLE ${table}`);
    }
    expect(migration).toContain('artifact_sha256');
    expect(migration).toContain('runtime_kind');
    expect(migration).toContain('uq_ml_model_deployments_active_target');
    expect(migration).toContain('register_ml_model_artifact');
    expect(migration).toContain('record_ml_model_evaluation');
    expect(migration).toContain('production deployment requires a passed model evaluation');
    expect(migration).toContain('model evaluation evidence is immutable');
    expect(migration).toContain("jsonb_array_length(requested_manifest->'features')");
  });

  it('uses bounded skip-locked prediction leases and generation fencing', () => {
    expect(migration).toContain('CREATE TABLE ml_prediction_requests');
    expect(migration).toContain('FOR UPDATE SKIP LOCKED');
    expect(migration).toContain('batch_limit > 100');
    expect(migration).toContain('generation = request.generation + 1');
    expect(migration).toContain('request.generation = expected_generation');
    expect(migration).toContain('attempts >= 10');
  });

  it('separates requester, inference, and operator capabilities', () => {
    expect(migration).toContain('eagleeye_ml_requester');
    expect(migration).toContain('eagleeye_ml_inference');
    expect(migration).toContain('eagleeye_ml_operator');
    expect(migration).toContain('SECURITY DEFINER');
    expect(migration).toContain('SET search_path = public, pg_temp');
    expect(migration).toContain('REVOKE ALL ON TABLE');
    expect(migration).toContain('idempotency key was reused with different prediction inputs');
    expect(migration).toContain('feature set version is immutable');
    expect(migration).toContain('persist_ml_feature_snapshot');
  });
});
