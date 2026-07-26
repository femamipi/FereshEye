import pg, { type Client as PgClient, type Pool as PgPool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { assertSafeRuntimeDatabaseRole } from '../auth/database-role.js';
import { createSecurityDependencies } from '../auth/runtime.js';
import { parseConfig } from '../config.js';
import { createCoreApiDependencies } from './runtime.js';

const { Client, Pool } = pg;
const liveDatabaseUrl = process.env.DATABASE_URL;
const shouldRun = process.env.RUN_DB_INTEGRATION === '1' && Boolean(liveDatabaseUrl);
const describeLive = shouldRun ? describe : describe.skip;

const otherTenantId = '20000000-0000-4000-8000-000000000098';
const seededPropertyId = '51000000-0000-4000-8000-000000000001';
const stateId = '10000000-0000-4000-8000-000000000001';
const countyId = '11000000-0000-4000-8000-000000000001';
const californiaStateId = '10000000-0000-4000-8000-000000000002';
const californiaCountyId = '11000000-0000-4000-8000-000000000002';
const seededParcelId = '50000000-0000-4000-8000-000000000001';
const seededLicensedImageId = '91000000-0000-4000-8000-000000000001';
const runtimeLogin = 'eagleeye_core_api_live';
const runtimePassword = 'eagleeye-core-live-test-password';
const runId = crypto.randomUUID();

function liveRequestId(action: string): string {
  return `live-core-api-${action}-${runId}`;
}

let adminClient: PgClient | undefined;
let runtimePool: PgPool | undefined;
let app: ReturnType<typeof createApp>;
let createdPropertyId = '';
let createdImageId = '';
let createdDocumentId = '';
let createdScenarioId = '';
let createdRiskId = '';

afterAll(async () => {
  await runtimePool?.end();
  if (adminClient) {
    if (createdPropertyId) {
      await adminClient.query('DELETE FROM properties WHERE property_id = $1;', [
        createdPropertyId,
      ]);
    }
    await adminClient.query(`DROP ROLE IF EXISTS ${runtimeLogin};`);
    await adminClient.end();
  }
});

describeLive('live core API and PostGIS integration', () => {
  beforeAll(async () => {
    adminClient = new Client({ connectionString: liveDatabaseUrl });
    await adminClient.connect();
    const schema = await adminClient.query(
      `SELECT to_regclass('properties') AS properties,
              to_regclass('property_images') AS property_images,
              EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_name = 'property_images' AND column_name = 'tenant_id'
              ) AS has_media_tenant,
              EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_name = 'properties' AND column_name = 'steward_tenant_id'
              ) AS has_property_steward,
              to_regclass('tenant_data_source_entitlements') AS entitlements;`,
    );
    if (
      !schema.rows[0]?.properties ||
      !schema.rows[0]?.property_images ||
      !schema.rows[0]?.has_media_tenant ||
      !schema.rows[0]?.has_property_steward ||
      !schema.rows[0]?.entitlements
    ) {
      throw new Error('Apply all database migrations before the core API live suite');
    }

    await adminClient.query(`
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
      GRANT eagleeye_runtime TO ${runtimeLogin};
    `);

    const runtimeUrl = new URL(liveDatabaseUrl as string);
    runtimeUrl.username = runtimeLogin;
    runtimeUrl.password = runtimePassword;
    runtimePool = new Pool({
      connectionString: runtimeUrl.toString(),
      max: 2,
      application_name: 'eagleeye-core-api-live-test',
    });
    await expect(assertSafeRuntimeDatabaseRole(runtimePool)).resolves.toEqual({
      roleName: runtimeLogin,
    });

    const config = parseConfig({
      NODE_ENV: 'test',
      AUTH_ENABLED: 'true',
      AUTH_ISSUER_URL: 'https://identity.eagleeye.local/',
      AUTH_AUDIENCE: 'eagleeye-api',
      AUTH_JWKS_URL: 'https://identity.eagleeye.local/.well-known/jwks.json',
      DATABASE_URL: liveDatabaseUrl,
    });
    const verifier = {
      verify: async () => ({
        actorType: 'user' as const,
        issuer: 'https://identity.eagleeye.local/',
        subject: 'demo-analyst',
        claims: {},
      }),
    };
    const security = createSecurityDependencies(config, runtimePool, verifier);
    app = createApp({
      security,
      coreApi: createCoreApiDependencies(runtimePool),
    });
  });

  it('reads every seeded property intelligence surface through the runtime role', async () => {
    const paths = [
      `/v1/properties/${seededPropertyId}`,
      `/v1/properties/${seededPropertyId}/history`,
      `/v1/properties/${seededPropertyId}/listings`,
      `/v1/properties/${seededPropertyId}/distress`,
      `/v1/properties/${seededPropertyId}/legal-events`,
      `/v1/properties/${seededPropertyId}/valuations`,
      `/v1/properties/${seededPropertyId}/risk-assessments`,
      `/v1/properties/${seededPropertyId}/scores/latest`,
      `/v1/properties/${seededPropertyId}/spatial-context`,
    ];

    for (const path of paths) {
      const response = await request(app)
        .get(path)
        .set('Authorization', 'Bearer live-core')
        .expect(200);
      expect(response.headers['cache-control']).toBe('private, no-store');
    }

    const listings = await request(app)
      .get(`/v1/properties/${seededPropertyId}/listings`)
      .set('Authorization', 'Bearer live-core')
      .expect(200);
    expect(listings.body.data.listings).toHaveLength(1);

    const map = await request(app)
      .get(
        '/v1/map/properties?minLongitude=-91.5&minLatitude=30&maxLongitude=-90.5&maxLatitude=31&limit=10',
      )
      .set('Authorization', 'Bearer live-core')
      .expect(200);
    expect(map.body.data).toMatchObject({ type: 'FeatureCollection' });
    expect(map.body.data.features.length).toBeLessThanOrEqual(10);
  });

  it('maps invalid relationships and coordinate pairs to safe client errors', async () => {
    await request(app)
      .post('/v1/properties')
      .set('Authorization', 'Bearer live-core')
      .send({
        stateId,
        countyId,
        normalizedAddress: 'Invalid coordinate fixture',
        stateCode: 'LA',
        propertyType: 'single_family',
        latitude: 30,
      })
      .expect(400);

    const mismatch = await request(app)
      .post('/v1/properties')
      .set('Authorization', 'Bearer live-core')
      .send({
        stateId: californiaStateId,
        countyId: californiaCountyId,
        parcelId: seededParcelId,
        normalizedAddress: 'Invalid parcel county fixture',
        stateCode: 'CA',
        propertyType: 'single_family',
      })
      .expect(409);
    expect(mismatch.body.error).toMatchObject({ code: 'CONFLICT' });

    await request(app)
      .post(`/v1/properties/${crypto.randomUUID()}/images`)
      .set('Authorization', 'Bearer live-core')
      .send({ imageType: 'exterior', imageUri: 's3://eagleeye-live/missing.jpg' })
      .expect(409);
  });

  it('treats global property scores as read-only for tenant runtime sessions', async () => {
    const client = await runtimePool!.connect();
    try {
      await client.query('BEGIN;');
      await client.query("SELECT set_config('app.tenant_id', $1, true);", [otherTenantId]);
      const visible = await client.query(
        `SELECT property_score_id FROM property_scores
         WHERE property_score_id = '83000000-0000-4000-8000-000000000001';`,
      );
      expect(visible.rowCount).toBe(1);
      const update = await client.query(
        `UPDATE property_scores SET unified_score = 1
         WHERE property_score_id = '83000000-0000-4000-8000-000000000001';`,
      );
      expect(update.rowCount).toBe(0);
      await expect(
        client.query(
          `INSERT INTO property_scores (property_id, tenant_id, unified_score)
           VALUES ($1, NULL, 1);`,
          [seededPropertyId],
        ),
      ).rejects.toThrow();
      await client.query('ROLLBACK;');
    } finally {
      client.release();
    }
  });

  it('rejects inconsistent property state and county references', async () => {
    const client = await runtimePool!.connect();
    try {
      await client.query('BEGIN;');
      await expect(
        client.query(
          `INSERT INTO properties (
             state_id, county_id, normalized_address, state_code, property_type
           ) VALUES (
             '10000000-0000-4000-8000-000000000002',
             $1,
             'Invalid cross-state live fixture',
             'CA',
             'single_family'
           );`,
          [countyId],
        ),
      ).rejects.toThrow();
      await client.query('ROLLBACK;');
    } finally {
      client.release();
    }
  });

  it('persists an audited tenant workflow and keeps spatial data consistent', async () => {
    const createResponse = await request(app)
      .post('/v1/properties')
      .set('Authorization', 'Bearer live-core')
      .set('x-request-id', liveRequestId('property-create'))
      .send({
        stateId,
        countyId,
        normalizedAddress: `Epic 4 Live ${crypto.randomUUID()}, New Orleans, LA`,
        city: 'New Orleans',
        stateCode: 'LA',
        postalCode: '70116',
        propertyType: 'single_family',
        latitude: 29.95,
        longitude: -90.07,
      })
      .expect(201);
    createdPropertyId = createResponse.body.data.propertyId as string;

    await request(app)
      .patch(`/v1/properties/${createdPropertyId}`)
      .set('Authorization', 'Bearer live-core')
      .set('x-request-id', liveRequestId('property-update'))
      .send({ latitude: 30.4515, longitude: -91.1871 })
      .expect(200);

    const spatial = await adminClient!.query(
      `SELECT ST_Y(geom) AS latitude, ST_X(geom) AS longitude
       FROM properties WHERE property_id = $1;`,
      [createdPropertyId],
    );
    expect(Number(spatial.rows[0]?.latitude)).toBeCloseTo(30.4515, 6);
    expect(Number(spatial.rows[0]?.longitude)).toBeCloseTo(-91.1871, 6);

    const imageResponse = await request(app)
      .post(`/v1/properties/${createdPropertyId}/images`)
      .set('Authorization', 'Bearer live-core')
      .set('x-request-id', liveRequestId('image-create'))
      .send({
        imageType: 'exterior',
        imageUri: 's3://eagleeye-live/epic-4-exterior.jpg',
        latitude: 30.4515,
        longitude: -91.1871,
        contentHash: `live-${crypto.randomUUID()}`,
      })
      .expect(201);
    createdImageId = imageResponse.body.data.imageId as string;

    const documentResponse = await request(app)
      .post(`/v1/properties/${createdPropertyId}/documents`)
      .set('Authorization', 'Bearer live-core')
      .set('x-request-id', liveRequestId('document-create'))
      .send({
        documentType: 'inspection_report',
        title: 'Epic 4 live inspection',
        fileUri: 's3://eagleeye-live/epic-4-inspection.pdf',
      })
      .expect(201);
    createdDocumentId = documentResponse.body.data.documentId as string;

    const scenarioResponse = await request(app)
      .post(`/v1/properties/${createdPropertyId}/underwriting-scenarios`)
      .set('Authorization', 'Bearer live-core')
      .set('x-request-id', liveRequestId('underwriting-create'))
      .send({
        strategy: 'flip',
        purchasePrice: 100000,
        repairCost: 50000,
        arv: 240000,
      })
      .expect(201);
    createdScenarioId = scenarioResponse.body.data.scenarioId as string;

    const riskResponse = await request(app)
      .post(`/v1/properties/${createdPropertyId}/risk-assessments`)
      .set('Authorization', 'Bearer live-core')
      .set('x-request-id', liveRequestId('risk-create'))
      .send({
        overallRiskScore: 44,
        repairRiskScore: 60,
        explanation: { source: 'epic-4-live-test' },
      })
      .expect(201);
    createdRiskId = riskResponse.body.data.riskAssessmentId as string;

    expect(createdImageId).toMatch(/^[0-9a-f-]{36}$/);
    expect(createdDocumentId).toMatch(/^[0-9a-f-]{36}$/);
    expect(createdScenarioId).toMatch(/^[0-9a-f-]{36}$/);
    expect(createdRiskId).toMatch(/^[0-9a-f-]{36}$/);

    const crossTenantClient = await runtimePool!.connect();
    try {
      await crossTenantClient.query('BEGIN;');
      await crossTenantClient.query("SELECT set_config('app.tenant_id', $1, true);", [
        otherTenantId,
      ]);
      const hidden = await crossTenantClient.query(
        `SELECT image_id FROM property_images WHERE image_id = $1;`,
        [createdImageId],
      );
      expect(hidden.rowCount).toBe(0);

      const hiddenLicensedImage = await crossTenantClient.query(
        `SELECT image_id FROM property_images WHERE image_id = $1;`,
        [seededLicensedImageId],
      );
      expect(hiddenLicensedImage.rowCount).toBe(0);

      const crossTenantUpdate = await crossTenantClient.query(
        `UPDATE properties SET city = 'Cross-tenant mutation'
         WHERE property_id = $1;`,
        [createdPropertyId],
      );
      expect(crossTenantUpdate.rowCount).toBe(0);

      await expect(
        crossTenantClient.query('SELECT raw_listing_payload FROM mls_listings LIMIT 1;'),
      ).rejects.toThrow();
      await crossTenantClient.query('ROLLBACK;');
    } finally {
      crossTenantClient.release();
    }

    const audit = await adminClient!.query(
      `SELECT outcome, resource_id FROM audit_logs
       WHERE request_id = $1
       ORDER BY created_at, audit_log_id;`,
      [liveRequestId('image-create')],
    );
    expect(audit.rows).toEqual([
      { outcome: 'attempted', resource_id: null },
      { outcome: 'succeeded', resource_id: createdImageId },
    ]);

    await adminClient!.query('REFRESH MATERIALIZED VIEW current_property_snapshot;');
    const activeSnapshot = await adminClient!.query(
      `SELECT latest_risk_score
       FROM current_property_snapshot
       WHERE property_id = $1;`,
      [createdPropertyId],
    );
    expect(activeSnapshot.rows).toEqual([{ latest_risk_score: null }]);

    await request(app)
      .delete(`/v1/properties/${createdPropertyId}`)
      .set('Authorization', 'Bearer live-core')
      .set('x-request-id', liveRequestId('property-archive'))
      .expect(204);
    const archived = await adminClient!.query(
      `SELECT record_status, archived_at IS NOT NULL AS has_archived_at
       FROM properties WHERE property_id = $1;`,
      [createdPropertyId],
    );
    expect(archived.rows[0]).toEqual({ record_status: 'archived', has_archived_at: true });

    await adminClient!.query('REFRESH MATERIALIZED VIEW current_property_snapshot;');
    const archivedSnapshot = await adminClient!.query(
      'SELECT property_id FROM current_property_snapshot WHERE property_id = $1;',
      [createdPropertyId],
    );
    expect(archivedSnapshot.rowCount).toBe(0);
  });

  it('installs the indexes required by owner and risk read paths', async () => {
    const indexes = await adminClient!.query<{ indexname: string }>(
      `SELECT indexname
       FROM pg_indexes
       WHERE indexname IN (
         'idx_properties_current_owner',
         'idx_risk_factors_assessment_date'
       )
       ORDER BY indexname;`,
    );
    expect(indexes.rows.map((row) => row.indexname)).toEqual([
      'idx_properties_current_owner',
      'idx_risk_factors_assessment_date',
    ]);
  });
});
