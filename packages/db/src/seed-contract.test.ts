import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadSeeds } from './seeds.js';

const seeds = loadSeeds();
const allSeedSql = seeds.map((seed) => readFileSync(seed.path, 'utf8')).join('\n');

describe('seed fixture contract', () => {
  it('loads deterministic seed files in order', () => {
    const ids = seeds.map((seed) => seed.id);

    expect(ids).toEqual(['0001', '0002', '0003', '0004']);
    expect(ids).toEqual([...ids].sort());
    expect(new Set(seeds.map((seed) => seed.checksum)).size).toBe(seeds.length);
  });

  it('seeds Louisiana and California reference coverage', () => {
    expect(allSeedSql).toContain("'LA', 'Louisiana'");
    expect(allSeedSql).toContain("'CA', 'California'");
    expect(allSeedSql).toContain('Orleans Parish Assessor Public Records');
    expect(allSeedSql).toContain('Los Angeles County Assessor Public Records');
  });

  it('includes relational fixtures for the acquisition intelligence path', () => {
    for (const fragment of [
      'INSERT INTO tenants',
      'INSERT INTO users',
      'INSERT INTO roles',
      'INSERT INTO parcels',
      'INSERT INTO properties',
      'INSERT INTO owners',
      'INSERT INTO ownership_history',
      'INSERT INTO mls_listings',
      'INSERT INTO valuations',
      'INSERT INTO ml_predictions',
      'INSERT INTO property_scores',
      'INSERT INTO risk_assessments',
      'INSERT INTO leads',
      'INSERT INTO property_images',
      'INSERT INTO vision_findings',
      'INSERT INTO auth_identities',
    ]) {
      expect(allSeedSql).toContain(fragment);
    }
  });
});
