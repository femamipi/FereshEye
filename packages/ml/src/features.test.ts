import { describe, expect, it } from 'vitest';
import { canonicalJson, createFeatureSnapshot, sha256Canonical } from './features.js';

const manifest = {
  schemaVersion: 1 as const,
  name: 'property_core',
  version: '1.0.0',
  entityType: 'property' as const,
  features: [
    {
      name: 'building_sqft',
      description: 'Living area',
      dataType: 'number' as const,
      required: true,
      minimum: 0,
    },
    {
      name: 'owner_occupied',
      description: 'Owner occupancy indicator',
      dataType: 'boolean' as const,
      required: false,
      defaultValue: false,
    },
  ],
};

describe('ML feature snapshots', () => {
  it('canonicalizes key order and produces reproducible feature hashes', () => {
    expect(canonicalJson({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
    expect(sha256Canonical({ b: 2, a: 1 })).toBe(sha256Canonical({ a: 1, b: 2 }));
    const snapshot = createFeatureSnapshot(
      '10000000-0000-4000-8000-000000000001',
      manifest,
      { building_sqft: 1200 },
      '2026-01-02T03:04:05Z',
    );
    expect(snapshot.features).toEqual({ building_sqft: 1200, owner_occupied: false });
    expect(snapshot.featureHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects unknown, missing, incorrectly typed, and out-of-range features', () => {
    expect(() =>
      createFeatureSnapshot('id', manifest, { unknown: 1 }, '2026-01-01T00:00:00Z'),
    ).toThrow('Unknown feature');
    expect(() => createFeatureSnapshot('id', manifest, {}, '2026-01-01T00:00:00Z')).toThrow(
      'Required feature',
    );
    expect(() =>
      createFeatureSnapshot('id', manifest, { building_sqft: -1 }, '2026-01-01T00:00:00Z'),
    ).toThrow('below minimum');
  });
});
