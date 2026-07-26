import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = fs.readFileSync(
  path.resolve(import.meta.dirname, '../migrations/0047_environmental_risk_enrichment.up.sql'),
  'utf8',
);

describe('property environmental risk enrichment', () => {
  it('selects the latest deterministic covering flood zone', () => {
    expect(migration).toContain('ST_Covers(zone.geometry, property.geom)');
    expect(migration).toContain('zone.effective_date DESC NULLS LAST');
    expect(migration).toContain("upper(zone.zone_code) ~ '^[AV]'");
    expect(migration).toContain('WHERE match_rank = 1');
  });

  it('uses index-friendly bounds before exact proximity checks', () => {
    expect(migration).toContain('zone.geometry && ST_Expand(property.geom, 0.30)');
    expect(migration).toContain('ST_DWithin(property.geog, zone.geometry::geography, 16093.44)');
    expect(migration).toContain('site.geom && ST_Expand(property.geom, 0.15)');
    expect(migration).toContain('ST_DWithin(property.geog, site.geom::geography, 8046.72)');
  });

  it('is bounded, idempotent, and restricted to ingestion workers', () => {
    expect(migration).toContain('jsonb_array_length(requested_property_ids) > 1000');
    expect(migration).toContain('DELETE FROM property_flood_risk risk');
    expect(migration).toContain('DELETE FROM property_hazard_exposures exposure');
    expect(migration).toContain('DELETE FROM property_environmental_risks risk');
    expect(migration).toContain(
      'REVOKE ALL ON FUNCTION enrich_property_environmental_risks_batch(jsonb, date) FROM PUBLIC',
    );
  });
});
