import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = fs.readFileSync(
  path.resolve(import.meta.dirname, '../migrations/0042_gis_foundation.up.sql'),
  'utf8',
);

describe('GIS foundation migration', () => {
  it('preserves coordinate provenance and WGS84 integrity', () => {
    expect(migration).toContain('CREATE TABLE property_coordinate_observations');
    expect(migration).toContain('raw_record_ingested_at');
    expect(migration).toContain('ST_SRID(geom) = 4326');
    expect(migration).toContain('ST_IsValid');
  });

  it('uses reclaimable database-clock leases and bounded keyset reads', () => {
    expect(migration).toContain('CREATE TABLE spatial_enrichment_runs');
    expect(migration).toContain('clock_timestamp()');
    expect(migration).toContain('list_properties_for_spatial_enrichment');
    expect(migration).toContain('LIMIT LEAST(GREATEST(requested_limit, 1), 1000)');
  });

  it('exposes run operations only through role-checked functions', () => {
    expect(migration).toContain("pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER')");
    expect(migration).toContain(
      'REVOKE ALL ON TABLE property_coordinate_observations, spatial_enrichment_runs FROM PUBLIC',
    );
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION');
  });
});
