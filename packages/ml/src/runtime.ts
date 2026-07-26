import { createHash, timingSafeEqual } from 'node:crypto';
import {
  modelArtifactSchema,
  registeredModelArtifactSchema,
  type FeatureVector,
  type ModelArtifact,
  type ModelPrediction,
  type RegisteredModelArtifact,
} from './contracts.js';

export interface ModelArtifactStore {
  read(uri: string, maximumBytes: number): Promise<Uint8Array>;
}

export class VerifiedModelLoader {
  public constructor(
    private readonly store: ModelArtifactStore,
    private readonly maximumBytes = 5_000_000,
  ) {
    if (!Number.isInteger(maximumBytes) || maximumBytes < 1 || maximumBytes > 5_000_000) {
      throw new TypeError('Model artifact limit must be between 1 and 5000000 bytes');
    }
  }

  public async load(registrationInput: RegisteredModelArtifact): Promise<SafeLinearModel> {
    const registration = registeredModelArtifactSchema.parse(registrationInput);
    if (registration.artifactSizeBytes > this.maximumBytes) {
      throw new Error('Registered model artifact exceeds the runtime byte limit');
    }
    const bytes = await this.store.read(registration.artifactUri, this.maximumBytes);
    if (bytes.byteLength !== registration.artifactSizeBytes) {
      throw new Error('Model artifact size does not match the registry');
    }
    const actualHash = createHash('sha256').update(bytes).digest();
    const expectedHash = Buffer.from(registration.artifactSha256, 'hex');
    if (actualHash.length !== expectedHash.length || !timingSafeEqual(actualHash, expectedHash)) {
      throw new Error('Model artifact integrity verification failed');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.from(bytes).toString('utf8'));
    } catch {
      throw new Error('Model artifact is not valid JSON');
    }
    const artifact = modelArtifactSchema.parse(parsed);
    if (
      artifact.predictionType !== registration.predictionType ||
      artifact.featureSetName !== registration.featureSetName ||
      artifact.featureSetVersion !== registration.featureSetVersion ||
      artifact.runtimeKind !== registration.runtimeKind
    ) {
      throw new Error('Model artifact metadata does not match the registry');
    }
    return new SafeLinearModel(artifact);
  }
}

export class SafeLinearModel {
  public constructor(private readonly artifact: ModelArtifact) {}

  public predict(features: FeatureVector): ModelPrediction {
    const values: number[] = [];
    const missingFeatures: string[] = [];
    for (let index = 0; index < this.artifact.featureOrder.length; index += 1) {
      const name = this.artifact.featureOrder[index]!;
      const value = features[name];
      if (value === undefined || value === null) {
        const imputed = this.artifact.imputationValues?.[index];
        if (imputed === undefined) throw new TypeError(`Model feature is missing: ${name}`);
        values.push(imputed);
        missingFeatures.push(name);
      } else if (typeof value === 'boolean') {
        values.push(value ? 1 : 0);
      } else if (typeof value === 'number' && Number.isFinite(value)) {
        values.push(value);
      } else {
        throw new TypeError(`Model feature must be numeric or boolean: ${name}`);
      }
    }

    const contributions = values.map((value, index) => {
      const scaled =
        (value - (this.artifact.means?.[index] ?? 0)) / (this.artifact.scales?.[index] ?? 1);
      return {
        feature: this.artifact.featureOrder[index]!,
        value,
        contribution: scaled * this.artifact.coefficients[index]!,
      };
    });
    const raw =
      this.artifact.intercept +
      contributions.reduce((total, contribution) => total + contribution.contribution, 0);
    let numericValue = this.artifact.modelType === 'logistic_regression' ? stableSigmoid(raw) : raw;
    numericValue = Math.max(
      this.artifact.outputMinimum ?? Number.NEGATIVE_INFINITY,
      Math.min(this.artifact.outputMaximum ?? Number.POSITIVE_INFINITY, numericValue),
    );
    const completeness = 1 - missingFeatures.length / this.artifact.featureOrder.length;
    const confidence = roundProbability(completeness * this.artifact.confidenceCalibration);
    const residual = this.artifact.residualStandardDeviation;
    const interval: [number | null, number | null] =
      residual === undefined
        ? [null, null]
        : [numericValue - 1.96 * residual, numericValue + 1.96 * residual];
    return {
      predictionType: this.artifact.predictionType,
      numericValue,
      confidence,
      intervalLow: interval[0],
      intervalHigh: interval[1],
      missingFeatures,
      contributions: contributions
        .sort((left, right) => Math.abs(right.contribution) - Math.abs(left.contribution))
        .slice(0, 20),
    };
  }
}

function stableSigmoid(value: number): number {
  if (value >= 0) {
    const exp = Math.exp(-value);
    return 1 / (1 + exp);
  }
  const exp = Math.exp(value);
  return exp / (1 + exp);
}

function roundProbability(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10_000) / 10_000;
}
