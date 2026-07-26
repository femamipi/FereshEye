import { describe, expect, it, vi } from 'vitest';
import type { MlPredictionRepository, PredictionClaim } from './repository.js';
import { MlInferenceRunner } from './inference.js';

const claim: PredictionClaim = {
  predictionRequestId: '10000000-0000-4000-8000-000000000001',
  propertyId: '20000000-0000-4000-8000-000000000001',
  featureSnapshotId: '30000000-0000-4000-8000-000000000001',
  generation: 2,
  features: { building_sqft: 1000 },
  registration: {
    modelVersionId: '40000000-0000-4000-8000-000000000001',
    predictionType: 'arv',
    featureSetName: 'property_core',
    featureSetVersion: '1.0.0',
    artifactUri: 's3://models/arv.json',
    artifactSha256: 'a'.repeat(64),
    artifactSizeBytes: 100,
    runtimeKind: 'safe_linear_v1',
  },
};

function repository(): MlPredictionRepository {
  return {
    claim: vi.fn().mockResolvedValue([claim]),
    complete: vi.fn().mockResolvedValue('50000000-0000-4000-8000-000000000001'),
    fail: vi.fn().mockResolvedValue(true),
  };
}

describe('ML inference runner', () => {
  it('loads the pinned model and completes a fenced prediction request', async () => {
    const repo = repository();
    const runner = new MlInferenceRunner(
      repo,
      {
        load: vi.fn().mockResolvedValue({
          predict: () => ({
            predictionType: 'arv',
            numericValue: 250_000,
            confidence: 0.8,
            intervalLow: 220_000,
            intervalHigh: 280_000,
            missingFeatures: [],
            contributions: [],
          }),
        }),
      },
      'ml-worker-test',
    );
    await expect(runner.runOnce()).resolves.toEqual({
      claimed: 1,
      completed: 1,
      failed: 0,
      stale: 0,
    });
    expect(repo.complete).toHaveBeenCalledWith(
      claim,
      'ml-worker-test',
      expect.objectContaining({ numericValue: 250_000 }),
    );
  });

  it('releases failed inference without persisting exception details', async () => {
    const repo = repository();
    const runner = new MlInferenceRunner(
      repo,
      {
        load: vi.fn().mockRejectedValue(new Error('s3 secret detail')),
      },
      'ml-worker-test',
    );
    await expect(runner.runOnce()).resolves.toEqual({
      claimed: 1,
      completed: 0,
      failed: 1,
      stale: 0,
    });
    expect(repo.fail).toHaveBeenCalledWith(claim, 'ml-worker-test', 'ML_INFERENCE_FAILED');
  });

  it('isolates malformed feature evidence to its claimed request', async () => {
    const repo = repository();
    vi.mocked(repo.claim).mockResolvedValue([{ ...claim, features: { building_sqft: 'bad' } }]);
    const runner = new MlInferenceRunner(
      repo,
      {
        load: vi.fn().mockResolvedValue({ predict: vi.fn() }),
      },
      'ml-worker-test',
    );
    await expect(runner.runOnce()).resolves.toMatchObject({ completed: 0, failed: 1 });
    expect(repo.fail).toHaveBeenCalledWith(
      expect.objectContaining({ predictionRequestId: claim.predictionRequestId }),
      'ml-worker-test',
      'ML_INFERENCE_FAILED',
    );
  });
});
