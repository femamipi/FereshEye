import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = fs.readFileSync(
  path.resolve(import.meta.dirname, '../migrations/0046_crime_statistics.up.sql'),
  'utf8',
);

describe('property crime statistics', () => {
  it('uses an explicit trailing-year window and one-mile geography radius', () => {
    expect(migration).toContain(
      'incident.incident_date BETWEEN requested_period_end - 364 AND requested_period_end',
    );
    expect(migration).toContain('ST_DWithin(property.geog, incident.geom::geography, 1609.344)');
    expect(migration).toContain('requested_period_end - 364');
  });

  it('persists explainable category counts, severity index, and county percentile', () => {
    expect(migration).toContain('violent_incidents');
    expect(migration).toContain('property_incidents');
    expect(migration).toContain("WHEN 'critical' THEN 5");
    expect(migration).toContain('percent_rank() OVER');
    expect(migration).toContain('PARTITION BY statistic.county_id');
    expect(migration).toContain('idx_property_crime_statistics_county_cohort');
    expect(migration).toContain('JOIN requested_counties requested_county');
  });

  it('is bounded and restricted to ingestion workers', () => {
    expect(migration).toContain('jsonb_array_length(requested_property_ids) > 1000');
    expect(migration).toContain("pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER')");
    expect(migration).toContain(
      'REVOKE ALL ON FUNCTION calculate_property_crime_statistics_batch(jsonb, date) FROM PUBLIC',
    );
  });
});
