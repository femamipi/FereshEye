import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = fs.readFileSync(
  path.resolve(import.meta.dirname, '../migrations/0044_neighborhood_assignment.up.sql'),
  'utf8',
);

describe('property neighborhood assignment', () => {
  it('selects one deterministic covering polygon per neighborhood type', () => {
    expect(migration).toContain('ST_Covers(neighborhood.geometry, property.geom)');
    expect(migration).toContain(
      'PARTITION BY property.property_id, neighborhood.neighborhood_type',
    );
    expect(migration).toContain('ST_Area(neighborhood.geometry::geography)');
    expect(migration).toContain('WHERE match_rank = 1');
  });

  it('reconciles stale assignments and remains idempotent', () => {
    expect(migration).toContain('DELETE FROM property_neighborhoods assignment');
    expect(migration).toContain('ON CONFLICT (property_id, neighborhood_id) DO UPDATE');
    expect(migration).toContain("'point_in_polygon'");
  });

  it('is bounded and available only to ingestion workers', () => {
    expect(migration).toContain('jsonb_array_length(requested_property_ids) > 1000');
    expect(migration).toContain("pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER')");
    expect(migration).toContain(
      'REVOKE ALL ON FUNCTION assign_property_neighborhoods_batch(jsonb) FROM PUBLIC',
    );
  });
});
