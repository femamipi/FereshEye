import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { featureSetManifestSchema } from './contracts.js';
import { createFeatureSnapshot, sha256Canonical } from './features.js';
import { MlInferenceRunner } from './inference.js';
import { PostgresMlRepository } from './repository.js';
import { VerifiedModelLoader } from './runtime.js';

const { Pool } = pg;
const runLive = process.env.RUN_ML_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

describe.skipIf(!runLive)('ML platform live integration', () => {
  const suffix = randomUUID().replaceAll('-', '');
  const login = `eagleeye_ml_test_${suffix}`;
  const password = `ml-${suffix}`;
  const featureSetName = `property_core_${suffix}`;
  const predictionType = `arv_${suffix}`;
  const modelName = `arv_model_${suffix}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const restricted = new Pool({
    connectionString: `postgres://${login}:${password}@localhost:5432/eagleeye`,
    max: 2,
  });
  let featureSetId: string | undefined;
  let modelVersionId: string | undefined;
  let propertyId: string | undefined;

  beforeAll(async () => {
    await admin.query(
      `CREATE ROLE ${login}
       LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
       PASSWORD '${password}';`,
    );
    await admin.query(
      `GRANT eagleeye_ml_requester, eagleeye_ml_inference, eagleeye_ml_operator TO ${login};`,
    );
  });

  afterAll(async () => {
    await restricted.end();
    if (modelVersionId) {
      await admin.query('DELETE FROM ml_prediction_requests WHERE model_version_id = $1;', [
        modelVersionId,
      ]);
      await admin.query('DELETE FROM ml_predictions WHERE model_version_id = $1;', [
        modelVersionId,
      ]);
      await admin.query('DELETE FROM ml_model_deployments WHERE model_version_id = $1;', [
        modelVersionId,
      ]);
      await admin.query('DELETE FROM ml_model_evaluations WHERE model_version_id = $1;', [
        modelVersionId,
      ]);
    }
    await admin.query('DELETE FROM ml_models WHERE model_name = $1;', [modelName]);
    if (featureSetId) {
      await admin.query('DELETE FROM ml_feature_snapshots WHERE feature_set_id = $1;', [
        featureSetId,
      ]);
      await admin.query('DELETE FROM ml_feature_sets WHERE feature_set_id = $1;', [featureSetId]);
    }
    await admin.query(
      `REVOKE eagleeye_ml_requester, eagleeye_ml_inference, eagleeye_ml_operator FROM ${login};`,
    );
    await admin.query(`DROP ROLE IF EXISTS ${login};`);
    await admin.end();
  });

  it('registers, evaluates, deploys, and executes an idempotent fenced prediction', async () => {
    const property = await admin.query<{ property_id: string }>(
      `SELECT property_id FROM properties WHERE record_status = 'active' LIMIT 1;`,
    );
    propertyId = property.rows[0]!.property_id;
    const manifest = featureSetManifestSchema.parse({
      schemaVersion: 1,
      name: featureSetName,
      version: '1.0.0',
      entityType: 'property',
      features: [
        {
          name: 'building_sqft',
          description: 'Living area',
          dataType: 'number',
          required: true,
          minimum: 0,
        },
      ],
    });
    const registeredFeatureSet = await restricted.query<{ feature_set_id: string }>(
      `SELECT register_ml_feature_set($1, $2, $3, $4, NULL) AS feature_set_id;`,
      [manifest.name, manifest.version, manifest, sha256Canonical(manifest)],
    );
    featureSetId = registeredFeatureSet.rows[0]!.feature_set_id;
    await expect(
      restricted.query(`SELECT activate_ml_feature_set($1);`, [featureSetId]),
    ).resolves.toBeDefined();

    const artifact = {
      schemaVersion: 1,
      runtimeKind: 'safe_linear_v1',
      modelType: 'linear_regression',
      predictionType,
      featureSetName,
      featureSetVersion: '1.0.0',
      featureOrder: ['building_sqft'],
      coefficients: [100],
      intercept: 20_000,
      confidenceCalibration: 0.9,
      residualStandardDeviation: 10_000,
    };
    const artifactBytes = Buffer.from(JSON.stringify(artifact));
    const artifactHash = createHash('sha256').update(artifactBytes).digest('hex');
    const registeredModel = await restricted.query<{ model_version_id: string }>(
      `SELECT register_ml_model_artifact(
         $1, 'linear', $2, 'property-intelligence', '1.0.0', $3,
         $4, $5, $6, 'safe_linear_v1', 'test-code-sha', '{}'::jsonb
       ) AS model_version_id;`,
      [
        modelName,
        predictionType,
        featureSetId,
        `memory://${modelName}/1.0.0`,
        artifactHash,
        artifactBytes.byteLength,
      ],
    );
    modelVersionId = registeredModel.rows[0]!.model_version_id;

    await expect(
      restricted.query(`SELECT activate_ml_model_deployment($1, $2, 'production', $3, NULL);`, [
        modelVersionId,
        predictionType,
        featureSetId,
      ]),
    ).rejects.toThrow('passed model evaluation');
    await restricted.query(
      `SELECT record_ml_model_evaluation(
         $1, 'holdout', 's3://datasets/holdout.parquet', $2,
         '{"mae":10000}'::jsonb, '{"max_mae":20000}'::jsonb, true, now()
       );`,
      [modelVersionId, 'b'.repeat(64)],
    );
    await restricted.query(`SELECT activate_ml_model_deployment($1, $2, 'production', $3, NULL);`, [
      modelVersionId,
      predictionType,
      featureSetId,
    ]);

    const snapshot = createFeatureSnapshot(
      propertyId,
      manifest,
      { building_sqft: 1200 },
      new Date().toISOString(),
    );
    const repository = new PostgresMlRepository(restricted);
    const snapshotId = await repository.persistFeatureSnapshot(featureSetId, snapshot);
    const idempotencyKey = `ml:${suffix}`;
    const requestId = await repository.enqueuePrediction(
      propertyId,
      predictionType,
      snapshotId,
      idempotencyKey,
    );
    await expect(
      repository.enqueuePrediction(propertyId, predictionType, snapshotId, idempotencyKey),
    ).resolves.toBe(requestId);

    const loader = new VerifiedModelLoader({
      read: async (uri) => {
        expect(uri).toBe(`memory://${modelName}/1.0.0`);
        return artifactBytes;
      },
    });
    const runner = new MlInferenceRunner(repository, loader, `ml-worker-${suffix}`, 10, 60);
    await expect(runner.runOnce()).resolves.toEqual({
      claimed: 1,
      completed: 1,
      failed: 0,
      stale: 0,
    });
    const persisted = await admin.query<{
      prediction_value_numeric: string;
      confidence_score: string;
    }>(
      `SELECT prediction.prediction_value_numeric, prediction.confidence_score
       FROM ml_prediction_requests request
       JOIN ml_predictions prediction ON prediction.prediction_id = request.prediction_id
       WHERE request.prediction_request_id = $1;`,
      [requestId],
    );
    expect(Number(persisted.rows[0]!.prediction_value_numeric)).toBe(140_000);
    expect(Number(persisted.rows[0]!.confidence_score)).toBe(0.9);

    await expect(restricted.query('SELECT * FROM ml_prediction_requests;')).rejects.toThrow(
      'permission denied',
    );
  }, 30_000);
});
