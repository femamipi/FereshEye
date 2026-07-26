import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationsDir = resolve(__dirname, '../migrations');
const up = readFileSync(
  resolve(migrationsDir, '0035_normalization_entity_resolution.up.sql'),
  'utf8',
);
const down = readFileSync(
  resolve(migrationsDir, '0035_normalization_entity_resolution.down.sql'),
  'utf8',
);
const readerUp = readFileSync(
  resolve(migrationsDir, '0036_normalization_raw_reader.up.sql'),
  'utf8',
);
const failureUp = readFileSync(
  resolve(migrationsDir, '0037_normalization_failure_marker.up.sql'),
  'utf8',
);
const nameResolutionUp = readFileSync(
  resolve(migrationsDir, '0038_normalization_function_name_resolution.up.sql'),
  'utf8',
);
const pagingIndexUp = readFileSync(
  resolve(migrationsDir, '0039_normalization_raw_paging_index.up.sql'),
  'utf8',
);
const privilegeHardeningUp = readFileSync(
  resolve(migrationsDir, '0040_normalization_read_privilege_hardening.up.sql'),
  'utf8',
);

describe('normalization and entity resolution schema', () => {
  it('stores versioned profiles, source links, lineage, reviews, and run outcomes', () => {
    for (const table of [
      'normalization_profiles',
      'normalization_runs',
      'canonical_property_source_links',
      'canonical_field_observations',
      'entity_resolution_reviews',
      'canonical_owner_source_links',
    ]) {
      expect(up).toContain(`CREATE TABLE ${table}`);
      expect(down).toContain(table);
    }
  });

  it('bounds candidate retrieval by jurisdiction and indexed blocking fields', () => {
    expect(up).toContain('find_property_resolution_candidates');
    expect(up).toContain('county.fips_code = requested_county_fips');
    expect(up).toContain('LIMIT LEAST(GREATEST(requested_limit, 1), 100)');
    expect(up).toContain('property.normalized_address % requested_normalized_address');
  });

  it('persists through a fixed-search-path least-privilege function', () => {
    expect(up).toContain('persist_normalized_property_record');
    expect(up).toContain("pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER')");
    expect(up).toContain('SET search_path = public, pg_temp');
    expect(up).toContain('SET row_security = off');
    expect(up).toContain('GRANT EXECUTE ON FUNCTION');
    expect(up).not.toContain('GRANT INSERT ON TABLE properties TO eagleeye_ingestion');
  });

  it('retains raw evidence and field lineage with restrictive deletion', () => {
    expect(up).toContain('canonical_field_observations');
    expect(up).toContain(
      'REFERENCES raw_source_records(raw_record_id, ingested_at) ON DELETE RESTRICT',
    );
    expect(up).toContain('UNIQUE (raw_record_id, raw_record_ingested_at, field_name)');
  });

  it('reads raw payloads only through a role-checked bounded function', () => {
    expect(readerUp).toContain('list_raw_records_for_normalization');
    expect(readerUp).toContain("pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER')");
    expect(readerUp).toContain('LIMIT LEAST(GREATEST(requested_limit, 1), 1000)');
    expect(readerUp).toContain('SET search_path = public, pg_temp');
    expect(readerUp).not.toContain('GRANT SELECT ON raw_source_records');
  });

  it('supports keyset paging within one ingestion job at raw-data scale', () => {
    expect(pagingIndexUp).toContain(
      'ON raw_source_records(ingestion_job_id, ingested_at, raw_record_id)',
    );
  });

  it('marks failures without granting direct raw-table visibility', () => {
    expect(failureUp).toContain('mark_raw_record_normalization_failed');
    expect(failureUp).toContain("pg_has_role(session_user, 'eagleeye_ingestion', 'MEMBER')");
    expect(failureUp).toContain('SET search_path = public, pg_temp');
    expect(failureUp).not.toContain('GRANT SELECT ON raw_source_records');
  });

  it('removes direct canonical and review reads from ingestion workers', () => {
    expect(privilegeHardeningUp).toContain('REVOKE SELECT ON');
    expect(privilegeHardeningUp).toContain('canonical_property_source_links');
    expect(privilegeHardeningUp).toContain('entity_resolution_reviews');
    expect(privilegeHardeningUp).toContain('FROM eagleeye_ingestion');
  });

  it('resolves PL/pgSQL locals without weakening qualified column references', () => {
    expect(nameResolutionUp).toContain('persist_normalized_property_record');
    expect(nameResolutionUp).toContain("plpgsql.variable_conflict = 'use_variable'");
    expect(up).toContain('state.state_code = state_code');
  });
});
