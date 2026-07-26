import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SafeLinearModel, VerifiedModelLoader } from './runtime.js';

const artifact = {
  schemaVersion: 1 as const,
  runtimeKind: 'safe_linear_v1' as const,
  modelType: 'linear_regression' as const,
  predictionType: 'arv',
  featureSetName: 'property_core',
  featureSetVersion: '1.0.0',
  featureOrder: ['building_sqft', 'condition_score'],
  coefficients: [100, 5000],
  intercept: 20_000,
  imputationValues: [1000, 0.5],
  outputMinimum: 0,
  residualStandardDeviation: 10_000,
  confidenceCalibration: 0.9,
};

describe('safe ML runtime', () => {
  it('runs bounded linear inference with imputation, confidence, intervals, and explanations', () => {
    const prediction = new SafeLinearModel(artifact).predict({ building_sqft: 1200 });
    expect(prediction.numericValue).toBe(142_500);
    expect(prediction.confidence).toBe(0.45);
    expect(prediction.intervalLow).toBe(122_900);
    expect(prediction.contributions[0]?.feature).toBe('building_sqft');
    expect(prediction.missingFeatures).toEqual(['condition_score']);
  });

  it('verifies artifact size, digest, and registry metadata before loading', async () => {
    const bytes = Buffer.from(JSON.stringify(artifact));
    const loader = new VerifiedModelLoader({
      read: async () => bytes,
    });
    const registration = {
      modelVersionId: '10000000-0000-4000-8000-000000000001',
      predictionType: 'arv',
      featureSetName: 'property_core',
      featureSetVersion: '1.0.0',
      artifactUri: 's3://models/arv/1.0.0.json',
      artifactSha256: createHash('sha256').update(bytes).digest('hex'),
      artifactSizeBytes: bytes.byteLength,
      runtimeKind: 'safe_linear_v1' as const,
    };
    await expect(loader.load(registration)).resolves.toBeInstanceOf(SafeLinearModel);
    await expect(loader.load({ ...registration, artifactSha256: '0'.repeat(64) })).rejects.toThrow(
      'integrity',
    );
  });
});
