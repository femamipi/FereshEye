import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadMigrations } from './migrations.js';

const migrationsDir = resolve(__dirname, '../migrations');
const allSql = readdirSync(migrationsDir)
  .filter((file) => file.endsWith('.up.sql'))
  .sort()
  .map((file) => readFileSync(resolve(migrationsDir, file), 'utf8'))
  .join('\n');

const requiredTables = [
  'states',
  'counties',
  'municipalities',
  'data_sources',
  'ingestion_jobs',
  'raw_source_records',
  'tenants',
  'users',
  'roles',
  'user_roles',
  'parcels',
  'properties',
  'property_addresses',
  'property_physical_history',
  'property_lifecycle_events',
  'owners',
  'owner_addresses',
  'ownership_history',
  'listing_sources',
  'mls_listings',
  'mls_price_history',
  'listing_status_history',
  'property_sales',
  'rental_listings',
  'rental_performance_history',
  'tax_assessments',
  'tax_bills',
  'tax_delinquency_events',
  'auction_events',
  'auction_status_history',
  'foreclosure_events',
  'legal_events',
  'code_violations',
  'probate_cases',
  'property_probate_links',
  'bankruptcy_cases',
  'property_bankruptcy_links',
  'vacancy_indicators',
  'neighborhoods',
  'property_neighborhoods',
  'neighborhood_statistics',
  'schools',
  'school_attendance_zones',
  'school_ratings',
  'property_school_assignments',
  'crime_incidents',
  'property_crime_statistics',
  'flood_zones',
  'property_flood_risk',
  'hazard_zones',
  'property_hazard_exposures',
  'environmental_sites',
  'property_environmental_risks',
  'ml_models',
  'ml_model_versions',
  'ml_feature_snapshots',
  'valuations',
  'comparable_sales_sets',
  'comparable_sales',
  'underwriting_scenarios',
  'rent_estimates',
  'renovation_projects',
  'renovation_line_items',
  'permits',
  'insurance_estimates',
  'insurance_claim_indicators',
  'score_profiles',
  'ml_predictions',
  'property_scores',
  'risk_assessments',
  'risk_factors',
  'leads',
  'deals',
  'workflow_tasks',
  'property_images',
  'vision_findings',
  'property_documents',
  'document_extractions',
  'audit_logs',
  'data_access_logs',
  'auth_identities',
  'service_accounts',
  'tenant_data_source_entitlements',
  'source_acquisition_configs',
  'source_acquisition_checkpoints',
  'source_record_deduplication',
  'source_acquisition_rate_limits',
  'source_acquisition_schedules',
  'orchestration_jobs',
  'orchestration_job_attempts',
  'orchestration_outbox',
  'orchestration_job_replays',
  'normalization_profiles',
  'normalization_runs',
  'canonical_property_source_links',
  'canonical_field_observations',
  'entity_resolution_reviews',
  'canonical_owner_source_links',
];

describe('schema contract', () => {
  it('has ordered migration pairs for every migration', () => {
    const migrations = loadMigrations();
    const ids = migrations.map((migration) => migration.id);

    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(ids.length);
    expect(migrations).toHaveLength(58);
  });

  it('creates every required Epic 2 table', () => {
    for (const table of requiredTables) {
      expect(allSql).toContain(`CREATE TABLE ${table}`);
    }
  });

  it('defines primary keys, foreign keys, and uniqueness constraints', () => {
    expect(allSql).toContain('PRIMARY KEY');
    expect(allSql).toContain('REFERENCES properties(property_id)');
    expect(allSql).toContain('REFERENCES tenants(tenant_id)');
    expect(allSql).toContain('REFERENCES owners(owner_id)');
    expect(allSql).toContain('UNIQUE (tenant_id, property_id)');
    expect(allSql).toContain('UNIQUE (property_id, probate_case_id)');
  });

  it('defines spatial PostGIS columns and GiST indexes', () => {
    for (const fragment of [
      'geometry(MultiPolygon, 4326)',
      'geometry(Point, 4326)',
      'geography(Point, 4326)',
      'USING gist(geometry)',
      'USING gist(geom)',
      'USING gist(geog)',
    ]) {
      expect(allSql).toContain(fragment);
    }
  });

  it('defines constraints for score and confidence ranges', () => {
    expect(allSql).toContain('data_confidence_score BETWEEN 0 AND 1');
    expect(allSql).toContain('unified_score BETWEEN 0 AND 100');
    expect(allSql).toContain('overall_risk_score BETWEEN 0 AND 100');
    expect(allSql).toContain('confidence_score BETWEEN 0 AND 1');
  });

  it('contains partition-ready high-volume raw source storage', () => {
    expect(allSql).toContain('PARTITION BY RANGE (ingested_at)');
    expect(allSql).toContain('PRIMARY KEY (raw_record_id, ingested_at)');
  });

  it('defines search-oriented trigram and jsonb indexes', () => {
    expect(allSql).toContain('gin(normalized_address gin_trgm_ops)');
    expect(allSql).toContain('gin(description gin_trgm_ops)');
    expect(allSql).toContain('gin(raw_payload jsonb_path_ops)');
    expect(allSql).toContain('gin(features jsonb_path_ops)');
  });
});
