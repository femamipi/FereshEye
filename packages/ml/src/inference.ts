import {
  featureVectorSchema,
  type FeatureVector,
  type ModelPrediction,
  type RegisteredModelArtifact,
} from './contracts.js';
import type { MlPredictionRepository } from './repository.js';

export interface PredictionModel {
  predict(features: FeatureVector): ModelPrediction;
}

export interface PredictionModelProvider {
  load(registration: RegisteredModelArtifact): Promise<PredictionModel>;
}

export interface MlInferenceRunResult {
  claimed: number;
  completed: number;
  failed: number;
  stale: number;
}

export class MlInferenceRunner {
  public constructor(
    private readonly repository: MlPredictionRepository,
    private readonly models: PredictionModelProvider,
    private readonly workerName: string,
    private readonly batchSize = 25,
    private readonly leaseSeconds = 120,
  ) {
    if (!workerName.trim() || workerName.length > 200) {
      throw new TypeError('ML worker name must be present and at most 200 characters');
    }
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
      throw new TypeError('ML inference batch size must be between 1 and 100');
    }
    if (!Number.isInteger(leaseSeconds) || leaseSeconds < 10 || leaseSeconds > 3600) {
      throw new TypeError('ML inference lease must be between 10 and 3600 seconds');
    }
  }

  public async runOnce(): Promise<MlInferenceRunResult> {
    const claims = await this.repository.claim(this.workerName, this.batchSize, this.leaseSeconds);
    const result: MlInferenceRunResult = {
      claimed: claims.length,
      completed: 0,
      failed: 0,
      stale: 0,
    };
    for (const claim of claims) {
      try {
        const model = await this.models.load(claim.registration);
        const prediction = model.predict(featureVectorSchema.parse(claim.features));
        if (prediction.predictionType !== claim.registration.predictionType) {
          throw new Error('Prediction type does not match the claimed model');
        }
        const predictionId = await this.repository.complete(claim, this.workerName, prediction);
        if (predictionId) result.completed += 1;
        else result.stale += 1;
      } catch {
        const failed = await this.repository.fail(claim, this.workerName, 'ML_INFERENCE_FAILED');
        if (failed) result.failed += 1;
        else result.stale += 1;
      }
    }
    return result;
  }
}
