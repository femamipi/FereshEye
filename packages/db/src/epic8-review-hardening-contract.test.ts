import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = fs.readFileSync(
  path.resolve(import.meta.dirname, '../migrations/0049_epic8_review_hardening.up.sql'),
  'utf8',
);

describe('Epic 8 review hardening', () => {
  it('fixes zero-incident crime math and refreshes the full affected cohort', () => {
    expect(migration).toContain('WHEN incident.crime_incident_id IS NULL THEN 0');
    expect(migration).toContain('source_data_source_ids');
    expect(migration).not.toContain('JOIN requested ON requested.property_id = cohort.property_id');
  });

  it('enforces source entitlements on source and derived GIS tables', () => {
    expect(migration).toContain('source_data_source_ids uuid[]');
    expect(migration).toContain('property_crime_statistics_source_select');
    expect(migration).toContain('property_school_assignments_source_select');
    expect(migration).toContain('ALTER TABLE');
    expect(migration).toContain('FORCE ROW LEVEL SECURITY');
  });

  it('queues reference invalidations and includes them in bounded property reads', () => {
    expect(migration).toContain('CREATE TABLE spatial_reference_invalidations');
    expect(migration).toContain('queue_spatial_reference_change');
    expect(migration).toContain('list_properties_for_spatial_enrichment_v2');
    expect(migration).toContain('LIMIT LEAST(GREATEST(requested_limit, 1), 1000)');
  });

  it('fences every mutating stage with a lease generation', () => {
    expect(migration).toContain('lease_generation bigint');
    expect(migration).toContain('assert_spatial_enrichment_fence');
    expect(migration).toContain('pg_advisory_xact_lock');
    expect(migration).toContain('enrich_property_coordinates_batch_fenced');
    expect(migration).toContain('finish_spatial_enrichment_run_v2');
  });

  it('uses an explicit date for replayable school assignment', () => {
    expect(migration).toContain('assign_property_schools_batch_v2');
    expect(migration).toContain('requested_as_of_date date');
    expect(migration).not.toContain('extract(year FROM current_date)');
  });

  it('adds the active map cursor index used by bounded viewport reads', () => {
    expect(migration).toContain('idx_properties_active_map_cursor');
    expect(migration).toContain("WHERE record_status = 'active' AND geom IS NOT NULL");
  });
});
