import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = fs.readFileSync(
  path.resolve(import.meta.dirname, '../migrations/0045_school_assignment.up.sql'),
  'utf8',
);

describe('property school assignment', () => {
  it('prefers authoritative zones and uses a bounded nearest-school fallback', () => {
    expect(migration).toContain('ST_Covers(zone.geometry, property.geom)');
    expect(migration).toContain("'attendance_zone'");
    expect(migration).toContain('ST_DWithin(property.geog, school.geom::geography, 32186.88)');
    expect(migration).toContain("'nearest_school'");
  });

  it('selects one deterministic assignment per school type', () => {
    expect(migration).toContain('PARTITION BY candidate.property_id, candidate.school_type');
    expect(migration).toContain('candidate.method_priority');
    expect(migration).toContain('WHERE assignment_rank = 1');
    expect(migration).toContain('DELETE FROM property_school_assignments assignment');
  });

  it('is bounded and restricted to ingestion workers', () => {
    expect(migration).toContain('jsonb_array_length(requested_property_ids) > 1000');
    expect(migration).toContain("pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER')");
    expect(migration).toContain(
      'REVOKE ALL ON FUNCTION assign_property_schools_batch(jsonb) FROM PUBLIC',
    );
  });
});
