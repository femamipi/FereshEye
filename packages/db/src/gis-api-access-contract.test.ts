import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = fs.readFileSync(
  path.resolve(import.meta.dirname, '../migrations/0048_gis_api_access.up.sql'),
  'utf8',
);

describe('GIS API database access', () => {
  it('grants read-only access to the spatial intelligence surface', () => {
    expect(migration).toContain('GRANT SELECT ON TABLE');
    expect(migration).toContain('property_neighborhoods');
    expect(migration).toContain('property_school_assignments');
    expect(migration).toContain('property_crime_statistics');
    expect(migration).toContain('property_flood_risk');
    expect(migration).toContain('property_hazard_exposures');
    expect(migration).toContain('property_environmental_risks');
    expect(migration).toContain('TO eagleeye_runtime');
    expect(migration).not.toContain('INSERT');
    expect(migration).not.toContain('UPDATE');
    expect(migration).not.toContain('DELETE');
  });
});
