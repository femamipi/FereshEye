import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = fs.readFileSync(
  path.resolve(import.meta.dirname, '../migrations/0043_property_coordinate_enrichment.up.sql'),
  'utf8',
);

describe('property coordinate enrichment', () => {
  it('prefers validated raw coordinates and falls back to valid parcel centroids', () => {
    expect(migration).toContain("'source_coordinate'");
    expect(migration).toContain("'parcel_centroid'");
    expect(migration).toContain('candidate.latitude BETWEEN -90 AND 90');
    expect(migration.indexOf('candidate.latitude BETWEEN -90 AND 90')).toBeLessThan(
      migration.indexOf('ORDER BY candidate.property_id, candidate.observed_at DESC'),
    );
    expect(migration).toContain("GeometryType(parcel.centroid) = 'POINT'");
  });

  it('preserves raw lineage and prevents older evidence from replacing canonical coordinates', () => {
    expect(migration).toContain('raw_record_ingested_at');
    expect(migration).toContain('property_coordinate_observations');
    expect(migration).toContain('selected.observed_at > property.canonical_coordinate_observed_at');
  });

  it('is bounded and available only to ingestion workers', () => {
    expect(migration).toContain('jsonb_array_length(requested_property_ids) > 1000');
    expect(migration).toContain("pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER')");
    expect(migration).toContain(
      'REVOKE ALL ON FUNCTION enrich_property_coordinates_batch(jsonb) FROM PUBLIC',
    );
  });
});
