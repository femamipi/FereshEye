import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RenovationEstimate, RepairCostCatalog, RenovationCategory } from './contracts.js';
import { PostgresVisionRepository } from './repository.js';

const { Pool } = pg;
const runLive = process.env.RUN_ML_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

const categories: RenovationCategory[] = [
  'roof',
  'foundation',
  'kitchen',
  'bathrooms',
  'windows',
  'electrical',
  'hvac',
  'plumbing',
  'flooring',
  'exterior',
  'landscaping',
  'mold',
  'water_damage',
  'structural_concerns',
];

describe.skipIf(!runLive)('vision renovation live integration', () => {
  const suffix = randomUUID().replaceAll('-', '');
  const login = `eagleeye_vision_test_${suffix}`;
  const password = `vision-${suffix}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const restricted = new Pool({
    connectionString: `postgres://${login}:${password}@localhost:5432/eagleeye`,
    max: 2,
  });
  let tenantId: string;
  let userId: string;
  let propertyId: string;
  let imageId: string;
  let modelId: string;
  let modelVersionId: string;
  let catalogId: string;

  beforeAll(async () => {
    await admin.query(
      `CREATE ROLE ${login}
       LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
       PASSWORD '${password}';`,
    );
    await admin.query(
      `GRANT eagleeye_vision_worker, eagleeye_vision_operator, eagleeye_vision_reviewer
       TO ${login};`,
    );
    const tenant = await admin.query<{ tenant_id: string }>(
      `INSERT INTO tenants (tenant_name, account_status)
       VALUES ($1, 'active') RETURNING tenant_id;`,
      [`Vision integration ${suffix}`],
    );
    tenantId = tenant.rows[0]!.tenant_id;
    const user = await admin.query<{ user_id: string }>(
      `INSERT INTO users (tenant_id, email, full_name, status)
       VALUES ($1, $2, 'Vision Reviewer', 'active') RETURNING user_id;`,
      [tenantId, `vision-${suffix}@example.test`],
    );
    userId = user.rows[0]!.user_id;
    const property = await admin.query<{ property_id: string }>(
      `SELECT property_id FROM properties WHERE record_status = 'active' LIMIT 1;`,
    );
    propertyId = property.rows[0]!.property_id;
    const image = await admin.query<{ image_id: string }>(
      `INSERT INTO property_images (
         tenant_id, property_id, image_type, image_uri, width_px, height_px,
         content_hash, image_quality_score
       )
       VALUES ($1, $2, 'roof', $3, 1200, 800, $4, 0.9)
       RETURNING image_id;`,
      [tenantId, propertyId, `memory://vision/${suffix}.jpg`, 'a'.repeat(64)],
    );
    imageId = image.rows[0]!.image_id;
    const model = await admin.query<{ model_id: string }>(
      `INSERT INTO ml_models (model_name, model_family, prediction_target)
       VALUES ($1, 'computer_vision', 'renovation_findings')
       RETURNING model_id;`,
      [`vision_model_${suffix}`],
    );
    modelId = model.rows[0]!.model_id;
    const version = await admin.query<{ model_version_id: string }>(
      `INSERT INTO ml_model_versions (model_id, version_label, status)
       VALUES ($1, '1.0.0', 'staging') RETURNING model_version_id;`,
      [modelId],
    );
    modelVersionId = version.rows[0]!.model_version_id;
  });

  afterAll(async () => {
    await restricted.end();
    if (propertyId && tenantId) {
      await admin.query(
        `DELETE FROM vision_renovation_estimates
         WHERE property_id = $1 AND tenant_id = $2;`,
        [propertyId, tenantId],
      );
    }
    if (imageId) await admin.query('DELETE FROM property_images WHERE image_id = $1;', [imageId]);
    if (catalogId) {
      await admin.query('DELETE FROM vision_cost_catalogs WHERE vision_cost_catalog_id = $1;', [
        catalogId,
      ]);
    }
    if (modelId) await admin.query('DELETE FROM ml_models WHERE model_id = $1;', [modelId]);
    if (userId) await admin.query('DELETE FROM users WHERE user_id = $1;', [userId]);
    if (tenantId) await admin.query('DELETE FROM tenants WHERE tenant_id = $1;', [tenantId]);
    await admin.query(
      `REVOKE eagleeye_vision_worker, eagleeye_vision_operator, eagleeye_vision_reviewer
       FROM ${login};`,
    );
    await admin.query(`DROP ROLE IF EXISTS ${login};`);
    await admin.end();
  });

  it('persists an idempotent analysis, estimate lineage, and tenant review', async () => {
    const repository = new PostgresVisionRepository(restricted);
    const catalog: RepairCostCatalog = {
      catalogVersion: `la-${suffix}`,
      stateCode: 'LA',
      effectiveDate: '2026-01-01',
      items: categories.map((category) => ({
        category,
        basis: 'finding',
        lowUnitCost: 100,
        baseUnitCost: 200,
        highUnitCost: 400,
      })),
    };
    catalogId = await repository.registerCatalog(catalog, 'Licensed integration fixture');
    await expect(repository.activateCatalog(catalogId)).resolves.toBe(true);

    const output = {
      schemaVersion: 1 as const,
      modelVersionId,
      image: {
        imageId,
        view: 'roof' as const,
        qualityScore: 0.9,
        findings: [
          {
            category: 'roof' as const,
            scopeKey: 'main',
            severity: 0.7,
            confidence: 0.9,
            quantity: 1,
          },
        ],
      },
    };
    const analysisId = await repository.persistAnalysis(output, `analysis:${suffix}`);
    await expect(repository.persistAnalysis(output, `analysis:${suffix}`)).resolves.toBe(
      analysisId,
    );

    const estimate: RenovationEstimate = {
      propertyId,
      estimate: 10000,
      low: 8000,
      high: 15000,
      confidence: 0.75,
      riskLevel: 'moderate',
      humanReviewRequired: true,
      reviewReasons: ['low_view_coverage'],
      imageCount: 1,
      viewCoverage: 0.125,
      breakdown: [
        {
          category: 'roof',
          low: 8000,
          estimate: 10000,
          high: 15000,
          confidence: 0.9,
          severity: 0.7,
          evidenceCount: 1,
        },
      ],
      explanation: { method: 'integration' },
    };
    const estimateId = await repository.persistEstimate(
      estimate,
      modelVersionId,
      catalogId,
      '2026-07-25',
      [analysisId],
      `estimate:${suffix}`,
    );
    await expect(
      repository.persistEstimate(
        estimate,
        modelVersionId,
        catalogId,
        '2026-07-25',
        [analysisId],
        `estimate:${suffix}`,
      ),
    ).resolves.toBe(estimateId);

    const client = await restricted.connect();
    try {
      await client.query('BEGIN;');
      await client.query(`SELECT set_config('app.tenant_id', $1, true);`, [tenantId]);
      const tenantRepository = new PostgresVisionRepository(client);
      await expect(
        tenantRepository.recordReview(
          estimateId,
          'inspection_required',
          null,
          null,
          'Structural inspection required before offer.',
          userId,
        ),
      ).resolves.toMatch(/^[a-f0-9-]{36}$/);
      await client.query('COMMIT;');
    } finally {
      client.release();
    }

    const evidence = await admin.query<{ finding_count: string; image_count: string }>(
      `SELECT
         (SELECT count(*)::text FROM vision_findings WHERE vision_analysis_id = $1) AS finding_count,
         (SELECT count(*)::text FROM vision_estimate_images
          WHERE vision_renovation_estimate_id = $2) AS image_count;`,
      [analysisId, estimateId],
    );
    expect(evidence.rows[0]).toEqual({ finding_count: '1', image_count: '1' });
  });
});
