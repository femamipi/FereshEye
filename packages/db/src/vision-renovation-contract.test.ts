import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(process.cwd(), 'migrations/0054_vision_renovation_analysis.up.sql'),
  'utf8',
);

describe('vision renovation database contract', () => {
  it('covers every required repair category with effective-dated regional costs', () => {
    for (const category of [
      'roof',
      'foundation',
      'kitchen',
      'bathrooms',
      'windows',
      'electrical',
      'hvac',
      'plumbing',
      'flooring',
      'exterior',
      'landscaping',
      'mold',
      'water_damage',
      'structural_concerns',
    ]) {
      expect(migration).toContain(`'${category}'`);
    }
    expect(migration).toContain('CREATE TABLE vision_cost_catalogs');
    expect(migration).toContain('effective_from');
    expect(migration).toContain('jsonb_array_length(requested_items) <> 14');
  });

  it('retains image, model, finding, estimate, and human-review lineage', () => {
    expect(migration).toContain('CREATE TABLE vision_analyses');
    expect(migration).toContain('CREATE TABLE vision_renovation_estimates');
    expect(migration).toContain('CREATE TABLE vision_estimate_images');
    expect(migration).toContain('CREATE TABLE vision_review_decisions');
    expect(migration).toContain('persist_vision_analysis');
    expect(migration).toContain('persist_vision_renovation_estimate');
    expect(migration).toContain('evidence does not match property and model');
  });

  it('enforces tenant isolation and worker/operator capability separation', () => {
    expect(migration).toContain('FORCE ROW LEVEL SECURITY');
    expect(migration).toContain('app_current_tenant_id()');
    expect(migration).toContain('eagleeye_vision_worker');
    expect(migration).toContain('eagleeye_vision_operator');
    expect(migration).toContain('SECURITY DEFINER');
    expect(migration).toContain('SET search_path = public, pg_temp');
    expect(migration).toContain('REVOKE ALL ON TABLE');
  });
});
