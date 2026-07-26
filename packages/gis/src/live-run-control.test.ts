import crypto from 'node:crypto';
import pg, { type Client as PgClient, type Pool as PgPool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SpatialRepository } from './repository.js';
import type { SpatialRunState } from './repository.js';

const { Client, Pool } = pg;
const liveDatabaseUrl = process.env.DATABASE_URL;
const shouldRun = process.env.RUN_DB_INTEGRATION === '1' && Boolean(liveDatabaseUrl);
const describeLive = shouldRun ? describe : describe.skip;
const runtimeLogin = 'eagleeye_gis_live';
const runtimePassword = 'eagleeye-gis-live-password';
const dataSourceId = crypto.randomUUID();
const ingestionJobId = crypto.randomUUID();
const parcelId = crypto.randomUUID();
const propertyId = crypto.randomUUID();
const neighborhoodId = crypto.randomUUID();
const schoolId = crypto.randomUUID();
const schoolZoneId = crypto.randomUUID();
const crimeIncidentId = crypto.randomUUID();
const floodZoneId = crypto.randomUUID();
const hazardZoneId = crypto.randomUUID();
const environmentalSiteId = crypto.randomUUID();
const zeroCrimePropertyId = crypto.randomUUID();
const cohortPropertyId = crypto.randomUUID();
const licensedSourceId = crypto.randomUUID();
const tenantId = crypto.randomUUID();
const entitlementReaderLogin = 'eagleeye_gis_entitlement_live';
const entitlementReaderPassword = 'eagleeye-gis-entitlement-live-password';

let admin: PgClient | undefined;
let runtime: PgPool | undefined;
let entitlementReader: PgPool | undefined;
let runState: SpatialRunState | undefined;
let runWorkerId = 'gis-live-worker';

describeLive('live GIS run control', () => {
  beforeAll(async () => {
    admin = new Client({ connectionString: liveDatabaseUrl });
    await admin.connect();
    await admin.query(
      `INSERT INTO data_sources (
         data_source_id, source_name, source_type, access_method, license_type,
         redistribution_allowed, commercial_use_allowed, status
       )
       VALUES ($1, 'Synthetic GIS Run Source', 'government_gis', 'file',
               'public_record_review_required', false, true, 'active');`,
      [dataSourceId],
    );
    await admin.query(
      `INSERT INTO ingestion_jobs (
         ingestion_job_id, data_source_id, job_type, status, completed_at
       )
       VALUES ($2, $1, 'gis_live', 'succeeded', clock_timestamp());`,
      [dataSourceId, ingestionJobId],
    );
    await admin.query(
      `INSERT INTO data_sources (
         data_source_id, source_name, source_type, access_method, license_type,
         redistribution_allowed, commercial_use_allowed, status
       )
       VALUES ($1, 'Synthetic Licensed GIS Source', 'licensed_vendor', 'api',
               'commercial_license', false, true, 'active');`,
      [licensedSourceId],
    );
    await admin.query(
      `INSERT INTO tenants (tenant_id, tenant_name, account_status)
       VALUES ($1, 'Synthetic GIS Entitlement Tenant', 'active');`,
      [tenantId],
    );
    await admin.query(
      `INSERT INTO parcels (
         parcel_id, state_id, county_id, apn, fips_code, centroid,
         data_source_id, source_confidence_score
       )
       SELECT $1, state.state_id, county.county_id, $2, county.fips_code,
              ST_SetSRID(ST_MakePoint(-90.0715, 29.9511), 4326),
              $3, 0.91
       FROM states state
       JOIN counties county ON county.state_id = state.state_id
       WHERE state.state_code = 'LA' AND county.fips_code = '22071';`,
      [parcelId, crypto.randomUUID().replaceAll('-', '').slice(0, 16), dataSourceId],
    );
    await admin.query(
      `INSERT INTO properties (
         property_id, state_id, county_id, parcel_id, normalized_address,
         state_code, property_type
       )
       SELECT $1, state.state_id, county.county_id, $2,
              'GIS LIVE PARCEL CENTROID', 'LA', 'single_family'
       FROM states state
       JOIN counties county ON county.state_id = state.state_id
       WHERE state.state_code = 'LA' AND county.fips_code = '22071';`,
      [propertyId, parcelId],
    );
    await admin.query(
      `INSERT INTO properties (
         property_id, state_id, county_id, normalized_address, state_code,
         property_type, latitude, longitude, geom, geog,
         canonical_coordinate_method, canonical_coordinate_observed_at
       )
       SELECT requested.property_id, state.state_id, county.county_id,
              requested.address, 'LA', 'single_family',
              requested.latitude, requested.longitude,
              ST_SetSRID(ST_MakePoint(requested.longitude, requested.latitude), 4326),
              ST_SetSRID(ST_MakePoint(requested.longitude, requested.latitude), 4326)::geography,
              'source_coordinate', clock_timestamp()
       FROM (
         VALUES
           ($1::uuid, 'GIS LIVE ZERO CRIME', 30.5000::numeric, -91.1500::numeric),
           ($2::uuid, 'GIS LIVE CRIME COHORT', 30.5100::numeric, -91.1600::numeric)
       ) requested(property_id, address, latitude, longitude)
       JOIN states state ON state.state_code = 'LA'
       JOIN counties county
         ON county.state_id = state.state_id AND county.fips_code = '22071';`,
      [zeroCrimePropertyId, cohortPropertyId],
    );
    await admin.query(
      `INSERT INTO neighborhoods (
         neighborhood_id, state_id, county_id, name, neighborhood_type, geometry
       )
       SELECT $1, state.state_id, county.county_id, 'Synthetic Live Neighborhood',
              'census_tract',
              ST_Multi(ST_MakeEnvelope(-90.08, 29.94, -90.06, 29.96, 4326))
       FROM states state
       JOIN counties county ON county.state_id = state.state_id
       WHERE state.state_code = 'LA' AND county.fips_code = '22071';`,
      [neighborhoodId],
    );
    await admin.query(
      `INSERT INTO schools (
         school_id, state_id, county_id, school_name, school_type,
         latitude, longitude, geom, data_source_id
       )
       SELECT $1, state.state_id, county.county_id, 'Synthetic Live School',
              'elementary', 29.952, -90.070,
              ST_SetSRID(ST_MakePoint(-90.070, 29.952), 4326), $2
       FROM states state
       JOIN counties county ON county.state_id = state.state_id
       WHERE state.state_code = 'LA' AND county.fips_code = '22071';`,
      [schoolId, dataSourceId],
    );
    await admin.query(
      `INSERT INTO school_attendance_zones (
         school_zone_id, school_id, school_year, geometry, data_source_id
       )
       VALUES (
         $1, $2, '2026-2027',
         ST_Multi(ST_MakeEnvelope(-90.08, 29.94, -90.06, 29.96, 4326)),
         $3
       );`,
      [schoolZoneId, schoolId, dataSourceId],
    );
    await admin.query(
      `INSERT INTO crime_incidents (
         crime_incident_id, state_id, county_id, incident_date,
         offense_category, severity, latitude, longitude, geom, data_source_id
       )
       SELECT $1, state.state_id, county.county_id, DATE '2026-07-25',
              'assault', 'high', 29.952, -90.070,
              ST_SetSRID(ST_MakePoint(-90.070, 29.952), 4326), $2
       FROM states state
       JOIN counties county ON county.state_id = state.state_id
       WHERE state.state_code = 'LA' AND county.fips_code = '22071';`,
      [crimeIncidentId, dataSourceId],
    );
    await admin.query(
      `INSERT INTO flood_zones (
         flood_zone_id, state_id, county_id, zone_code, flood_risk_category,
         effective_date, geometry, data_source_id
       )
       SELECT $1, state.state_id, county.county_id, 'AE', 'high',
              DATE '2025-01-01',
              ST_Multi(ST_MakeEnvelope(-90.08, 29.94, -90.06, 29.96, 4326)), $2
       FROM states state
       JOIN counties county ON county.state_id = state.state_id
       WHERE state.state_code = 'LA' AND county.fips_code = '22071';`,
      [floodZoneId, dataSourceId],
    );
    await admin.query(
      `INSERT INTO hazard_zones (
         hazard_zone_id, state_id, county_id, hazard_type, severity,
         risk_score, effective_date, geometry, data_source_id
       )
       SELECT $1, state.state_id, county.county_id, 'hurricane_wind', 'high',
              0.8000, DATE '2025-01-01',
              ST_Multi(ST_MakeEnvelope(-90.08, 29.94, -90.06, 29.96, 4326)), $2
       FROM states state
       JOIN counties county ON county.state_id = state.state_id
       WHERE state.state_code = 'LA' AND county.fips_code = '22071';`,
      [hazardZoneId, dataSourceId],
    );
    await admin.query(
      `INSERT INTO environmental_sites (
         environmental_site_id, site_name, site_type, regulatory_program,
         status, state_id, county_id, latitude, longitude, geom, data_source_id
       )
       SELECT $1, 'Synthetic Brownfield', 'brownfield', 'state_cleanup',
              'active', state.state_id, county.county_id, 29.952, -90.070,
              ST_SetSRID(ST_MakePoint(-90.070, 29.952), 4326), $2
       FROM states state
       JOIN counties county ON county.state_id = state.state_id
       WHERE state.state_code = 'LA' AND county.fips_code = '22071';`,
      [environmentalSiteId, dataSourceId],
    );
    await admin.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${runtimeLogin}') THEN
          CREATE ROLE ${runtimeLogin} LOGIN INHERIT
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
            PASSWORD '${runtimePassword}';
        END IF;
      END;
      $$;
      ALTER ROLE ${runtimeLogin} WITH LOGIN INHERIT
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
        PASSWORD '${runtimePassword}';
      GRANT eagleeye_ingestion TO ${runtimeLogin};
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_roles WHERE rolname = '${entitlementReaderLogin}'
        ) THEN
          CREATE ROLE ${entitlementReaderLogin} LOGIN INHERIT
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
            PASSWORD '${entitlementReaderPassword}';
        END IF;
      END;
      $$;
      ALTER ROLE ${entitlementReaderLogin} WITH LOGIN INHERIT
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
        PASSWORD '${entitlementReaderPassword}';
      GRANT eagleeye_runtime TO ${entitlementReaderLogin};
    `);
    const runtimeUrl = new URL(liveDatabaseUrl as string);
    runtimeUrl.username = runtimeLogin;
    runtimeUrl.password = runtimePassword;
    runtime = new Pool({ connectionString: runtimeUrl.toString(), max: 2 });
    const readerUrl = new URL(liveDatabaseUrl as string);
    readerUrl.username = entitlementReaderLogin;
    readerUrl.password = entitlementReaderPassword;
    entitlementReader = new Pool({ connectionString: readerUrl.toString(), max: 1 });
    runState = await new SpatialRepository(runtime).startRun({
      ingestionJobId,
      dataSourceId,
      workerId: 'gis-live-worker',
      leaseSeconds: 300,
    });
  });

  afterAll(async () => {
    if (runtime && runState?.acquired) {
      await new SpatialRepository(runtime)
        .finishRun(runState.runId, runWorkerId, runState.leaseGeneration, 'succeeded', {
          propertiesRead: 1,
          coordinatesUpdated: 1,
          neighborhoodsAssigned: 1,
          schoolsAssigned: 1,
          crimeStatisticsUpdated: 1,
          floodRisksUpdated: 1,
          hazardExposuresUpdated: 1,
          environmentalRisksUpdated: 1,
        })
        .catch(() => undefined);
    }
    await runtime?.end();
    await entitlementReader?.end();
    if (admin) {
      await admin.query(`DELETE FROM spatial_enrichment_runs WHERE ingestion_job_id = $1;`, [
        ingestionJobId,
      ]);
      await admin.query(`DELETE FROM properties WHERE property_id = $1;`, [propertyId]);
      await admin.query(`DELETE FROM properties WHERE property_id IN ($1, $2);`, [
        zeroCrimePropertyId,
        cohortPropertyId,
      ]);
      await admin.query(`DELETE FROM neighborhoods WHERE neighborhood_id = $1;`, [neighborhoodId]);
      await admin.query(`DELETE FROM schools WHERE school_id = $1;`, [schoolId]);
      await admin.query(`DELETE FROM crime_incidents WHERE crime_incident_id = $1;`, [
        crimeIncidentId,
      ]);
      await admin.query(`DELETE FROM flood_zones WHERE flood_zone_id = $1;`, [floodZoneId]);
      await admin.query(`DELETE FROM hazard_zones WHERE hazard_zone_id = $1;`, [hazardZoneId]);
      await admin.query(`DELETE FROM environmental_sites WHERE environmental_site_id = $1;`, [
        environmentalSiteId,
      ]);
      await admin.query(`DELETE FROM parcels WHERE parcel_id = $1;`, [parcelId]);
      await admin.query(`DELETE FROM ingestion_jobs WHERE ingestion_job_id = $1;`, [
        ingestionJobId,
      ]);
      await admin.query(`DELETE FROM data_sources WHERE data_source_id = $1;`, [dataSourceId]);
      await admin.query(`DELETE FROM data_sources WHERE data_source_id = $1;`, [licensedSourceId]);
      await admin.query(`DELETE FROM tenants WHERE tenant_id = $1;`, [tenantId]);
      await admin.query(`DROP ROLE IF EXISTS ${runtimeLogin};`);
      await admin.query(`DROP ROLE IF EXISTS ${entitlementReaderLogin};`);
      await admin.end();
    }
  });

  it('claims and completes through bounded functions without direct table access', async () => {
    if (!runtime) throw new Error('GIS live runtime was not initialized');
    const repository = new SpatialRepository(runtime);
    if (!runState) throw new Error('GIS live run was not initialized');
    const state = runState;
    expect(state).toMatchObject({ acquired: true, status: 'running' });
    await expect(
      repository.listPropertyIds(
        state.runId,
        'gis-live-worker',
        state.leaseGeneration,
        ingestionJobId,
        null,
        100,
      ),
    ).resolves.toContain(propertyId);
    await expect(
      repository.renewLease(state.runId, 'gis-live-worker', state.leaseGeneration, 300),
    ).resolves.toBeUndefined();
    await expect(
      runtime.query(`SELECT count(*) FROM spatial_enrichment_runs;`),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('uses a parcel centroid through the restricted coordinate function', async () => {
    if (!runtime || !admin) throw new Error('GIS live runtime was not initialized');
    if (!runState) throw new Error('GIS live run was not initialized');
    const repository = new SpatialRepository(runtime);
    await expect(
      repository.enrichCoordinates(runState.runId, 'gis-live-worker', runState.leaseGeneration, [
        propertyId,
      ]),
    ).resolves.toEqual({
      processed: 1,
      canonicalUpdated: 1,
    });
    const result = await admin.query(
      `SELECT latitude, longitude, canonical_coordinate_method,
              ST_SRID(geom) AS srid,
              (SELECT count(*)::int FROM property_coordinate_observations observation
               WHERE observation.property_id = properties.property_id) AS observations
       FROM properties WHERE property_id = $1;`,
      [propertyId],
    );
    expect(result.rows[0]).toMatchObject({
      latitude: '29.9511000',
      longitude: '-90.0715000',
      canonical_coordinate_method: 'parcel_centroid',
      srid: 4326,
      observations: 1,
    });
  });

  it('assigns a covering neighborhood idempotently through the restricted function', async () => {
    if (!runtime || !admin) throw new Error('GIS live runtime was not initialized');
    if (!runState) throw new Error('GIS live run was not initialized');
    const repository = new SpatialRepository(runtime);
    await expect(
      repository.assignNeighborhoods(runState.runId, 'gis-live-worker', runState.leaseGeneration, [
        propertyId,
      ]),
    ).resolves.toBe(1);
    await expect(
      repository.assignNeighborhoods(runState.runId, 'gis-live-worker', runState.leaseGeneration, [
        propertyId,
      ]),
    ).resolves.toBe(1);

    const result = await admin.query(
      `SELECT neighborhood_id, match_method, confidence_score
       FROM property_neighborhoods
       WHERE property_id = $1;`,
      [propertyId],
    );
    expect(result.rows).toEqual([
      {
        neighborhood_id: neighborhoodId,
        match_method: 'point_in_polygon',
        confidence_score: '1.0000',
      },
    ]);
  });

  it('prefers an attendance-zone school through the restricted function', async () => {
    if (!runtime || !admin) throw new Error('GIS live runtime was not initialized');
    if (!runState) throw new Error('GIS live run was not initialized');
    const repository = new SpatialRepository(runtime);
    await expect(
      repository.assignSchools(
        runState.runId,
        'gis-live-worker',
        runState.leaseGeneration,
        [propertyId],
        '2026-07-25',
      ),
    ).resolves.toBe(1);
    await expect(
      repository.assignSchools(
        runState.runId,
        'gis-live-worker',
        runState.leaseGeneration,
        [propertyId],
        '2026-07-25',
      ),
    ).resolves.toBe(1);

    const result = await admin.query(
      `SELECT school_id, school_zone_id, school_year, assignment_method,
              confidence_score
       FROM property_school_assignments
       WHERE property_id = $1;`,
      [propertyId],
    );
    expect(result.rows).toEqual([
      {
        school_id: schoolId,
        school_zone_id: schoolZoneId,
        school_year: '2026-2027',
        assignment_method: 'attendance_zone',
        confidence_score: '1.0000',
      },
    ]);

    await expect(
      repository.assignSchools(
        runState.runId,
        runWorkerId,
        runState.leaseGeneration,
        [propertyId],
        '2027-07-25',
      ),
    ).resolves.toBe(1);
    const replayed = await admin.query(
      `SELECT school_year, assignment_method
       FROM property_school_assignments WHERE property_id = $1;`,
      [propertyId],
    );
    expect(replayed.rows).toEqual([
      { school_year: '2027-2028', assignment_method: 'nearest_school' },
    ]);
  });

  it('calculates reproducible one-mile crime statistics through the restricted function', async () => {
    if (!runtime || !admin) throw new Error('GIS live runtime was not initialized');
    if (!runState) throw new Error('GIS live run was not initialized');
    const repository = new SpatialRepository(runtime);
    await expect(
      repository.calculateCrimeStatistics(
        runState.runId,
        'gis-live-worker',
        runState.leaseGeneration,
        [propertyId],
        '2026-07-25',
      ),
    ).resolves.toBe(1);

    const result = await admin.query(
      `SELECT total_incidents, violent_incidents, property_incidents,
              crime_index, percentile_county
       FROM property_crime_statistics
       WHERE property_id = $1 AND period_end = DATE '2026-07-25';`,
      [propertyId],
    );
    expect(result.rows).toEqual([
      {
        total_incidents: 1,
        violent_incidents: 1,
        property_incidents: 0,
        crime_index: '4.0000',
        percentile_county: '0.0000',
      },
    ]);

    await expect(
      repository.calculateCrimeStatistics(
        runState.runId,
        runWorkerId,
        runState.leaseGeneration,
        [zeroCrimePropertyId],
        '2099-12-31',
      ),
    ).resolves.toBe(1);
    const zeroCrime = await admin.query(
      `SELECT total_incidents, crime_index
       FROM property_crime_statistics
       WHERE property_id = $1 AND period_end = DATE '2099-12-31';`,
      [zeroCrimePropertyId],
    );
    expect(zeroCrime.rows).toEqual([{ total_incidents: 0, crime_index: '0.0000' }]);

    await admin.query(
      `INSERT INTO property_crime_statistics (
         property_id, county_id, period_start, period_end, radius_miles,
         total_incidents, violent_incidents, property_incidents, crime_index
       )
       SELECT $1, county_id, DATE '2026-07-26' - 364, DATE '2026-07-26',
              1.000, 100, 100, 0, 100
       FROM properties WHERE property_id = $1;`,
      [cohortPropertyId],
    );
    await repository.calculateCrimeStatistics(
      runState.runId,
      runWorkerId,
      runState.leaseGeneration,
      [propertyId],
      '2026-07-26',
    );
    const cohort = await admin.query(
      `SELECT percentile_county
       FROM property_crime_statistics
       WHERE property_id = $1 AND period_end = DATE '2026-07-26';`,
      [cohortPropertyId],
    );
    expect(cohort.rows[0]?.percentile_county).toBe('100.0000');
  });

  it('enforces licensed-source RLS for derived crime statistics', async () => {
    if (!admin || !entitlementReader) {
      throw new Error('GIS entitlement reader was not initialized');
    }
    await admin.query(
      `INSERT INTO property_crime_statistics (
         property_id, county_id, period_start, period_end, radius_miles,
         total_incidents, violent_incidents, property_incidents, crime_index,
         source_data_source_ids
       )
       SELECT $1, county_id, DATE '2024-01-01', DATE '2024-12-31', 1.000,
              1, 1, 0, 4, ARRAY[$2::uuid]
       FROM properties WHERE property_id = $1;`,
      [propertyId, licensedSourceId],
    );

    const client = await entitlementReader.connect();
    try {
      await client.query('BEGIN;');
      await client.query(`SELECT set_config('app.tenant_id', $1, true);`, [tenantId]);
      const hidden = await client.query(
        `SELECT property_crime_stat_id FROM property_crime_statistics
         WHERE property_id = $1 AND period_end = DATE '2024-12-31';`,
        [propertyId],
      );
      expect(hidden.rowCount).toBe(0);
      await client.query('ROLLBACK;');
    } finally {
      client.release();
    }
  });

  it('enriches flood, hazard, and environmental risks through the restricted function', async () => {
    if (!runtime || !admin) throw new Error('GIS live runtime was not initialized');
    if (!runState) throw new Error('GIS live run was not initialized');
    const repository = new SpatialRepository(runtime);
    await expect(
      repository.enrichEnvironmentalRisks(
        runState.runId,
        'gis-live-worker',
        runState.leaseGeneration,
        [propertyId],
        '2026-07-25',
      ),
    ).resolves.toEqual({
      floodRisksUpdated: 1,
      hazardExposuresUpdated: 1,
      environmentalRisksUpdated: 1,
    });

    const result = await admin.query(
      `SELECT
         (SELECT count(*)::int FROM property_flood_risk WHERE property_id = $1) AS floods,
         (SELECT count(*)::int FROM property_hazard_exposures WHERE property_id = $1) AS hazards,
         (SELECT count(*)::int FROM property_environmental_risks WHERE property_id = $1)
           AS environmental,
         (SELECT in_special_flood_hazard_area FROM property_flood_risk
          WHERE property_id = $1 LIMIT 1) AS sfha,
         (SELECT intersects_zone FROM property_hazard_exposures
          WHERE property_id = $1 LIMIT 1) AS intersects;`,
      [propertyId],
    );
    expect(result.rows[0]).toEqual({
      floods: 1,
      hazards: 1,
      environmental: 1,
      sfha: true,
      intersects: true,
    });
  });

  it('rejects a stale generation after lease takeover', async () => {
    if (!runtime || !admin || !runState) {
      throw new Error('GIS live run was not initialized');
    }
    const previous = runState;
    await admin.query(
      `UPDATE spatial_enrichment_runs
       SET lease_expires_at = clock_timestamp() - interval '1 second'
       WHERE spatial_enrichment_run_id = $1;`,
      [previous.runId],
    );
    const repository = new SpatialRepository(runtime);
    runWorkerId = 'gis-live-takeover-worker';
    runState = await repository.startRun({
      ingestionJobId,
      dataSourceId,
      workerId: runWorkerId,
      leaseSeconds: 300,
    });
    expect(runState.leaseGeneration).toBeGreaterThan(previous.leaseGeneration);
    await expect(
      repository.assignNeighborhoods(previous.runId, 'gis-live-worker', previous.leaseGeneration, [
        propertyId,
      ]),
    ).rejects.toMatchObject({ code: '55000' });
  });
});
