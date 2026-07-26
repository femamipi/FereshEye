import type { Pool } from 'pg';
import type { FeatureSnapshot, ModelPrediction } from './contracts.js';
import type { RegisteredModelArtifact } from './contracts.js';

interface PredictionClaimRow {
  prediction_request_id: string;
  property_id: string;
  prediction_type: string;
  model_version_id: string;
  feature_snapshot_id: string;
  generation: string | number;
  features: unknown;
  artifact_uri: string;
  artifact_sha256: string;
  artifact_size_bytes: number;
  runtime_kind: 'safe_linear_v1';
  feature_set_name: string;
  feature_set_version: string;
}

export interface PredictionClaim {
  predictionRequestId: string;
  propertyId: string;
  featureSnapshotId: string;
  generation: number;
  features: unknown;
  registration: RegisteredModelArtifact;
}

export interface MlPredictionRepository {
  claim(workerName: string, limit: number, leaseSeconds: number): Promise<PredictionClaim[]>;
  complete(
    claim: PredictionClaim,
    workerName: string,
    prediction: ModelPrediction,
  ): Promise<string | null>;
  fail(claim: PredictionClaim, workerName: string, errorCode: string): Promise<boolean>;
}

export class PostgresMlRepository implements MlPredictionRepository {
  public constructor(private readonly pool: Pick<Pool, 'query'>) {}

  public async persistFeatureSnapshot(
    featureSetId: string,
    snapshot: FeatureSnapshot,
  ): Promise<string> {
    const result = await this.pool.query<{ feature_snapshot_id: string }>(
      `SELECT persist_ml_feature_snapshot($1, $2, $3, $4, $5)
         AS feature_snapshot_id;`,
      [
        snapshot.propertyId,
        featureSetId,
        snapshot.features,
        snapshot.featureHash,
        snapshot.observedAt,
      ],
    );
    const id = result.rows[0]?.feature_snapshot_id;
    if (!id) throw new Error('Feature snapshot persistence returned no identifier');
    return id;
  }

  public async enqueuePrediction(
    propertyId: string,
    predictionType: string,
    featureSnapshotId: string,
    idempotencyKey: string,
    modelVersionId?: string,
  ): Promise<string> {
    const result = await this.pool.query<{ prediction_request_id: string }>(
      `SELECT enqueue_ml_prediction_request($1, $2, $3, $4, $5)
         AS prediction_request_id;`,
      [propertyId, predictionType, featureSnapshotId, idempotencyKey, modelVersionId ?? null],
    );
    const id = result.rows[0]?.prediction_request_id;
    if (!id) throw new Error('Prediction enqueue returned no identifier');
    return id;
  }

  public async claim(
    workerName: string,
    limit: number,
    leaseSeconds: number,
  ): Promise<PredictionClaim[]> {
    const result = await this.pool.query<PredictionClaimRow>(
      `SELECT *
       FROM claim_ml_prediction_requests($1, $2, $3);`,
      [workerName, limit, leaseSeconds],
    );
    return result.rows.map((row) => {
      const generation = Number(row.generation);
      if (!Number.isSafeInteger(generation) || generation < 1) {
        throw new Error('Prediction generation exceeds the safe integer range');
      }
      return {
        predictionRequestId: row.prediction_request_id,
        propertyId: row.property_id,
        featureSnapshotId: row.feature_snapshot_id,
        generation,
        features: row.features,
        registration: {
          modelVersionId: row.model_version_id,
          predictionType: row.prediction_type,
          featureSetName: row.feature_set_name,
          featureSetVersion: row.feature_set_version,
          artifactUri: row.artifact_uri,
          artifactSha256: row.artifact_sha256,
          artifactSizeBytes: row.artifact_size_bytes,
          runtimeKind: row.runtime_kind,
        },
      };
    });
  }

  public async complete(
    claim: PredictionClaim,
    workerName: string,
    prediction: ModelPrediction,
  ): Promise<string | null> {
    const result = await this.pool.query<{ prediction_id: string | null }>(
      `SELECT complete_ml_prediction_request($1, $2, $3, $4, $5, $6, $7, $8)
         AS prediction_id;`,
      [
        claim.predictionRequestId,
        claim.generation,
        workerName,
        prediction.numericValue,
        prediction.confidence,
        prediction.intervalLow,
        prediction.intervalHigh,
        {
          missingFeatures: prediction.missingFeatures,
          contributions: prediction.contributions,
        },
      ],
    );
    return result.rows[0]?.prediction_id ?? null;
  }

  public async fail(
    claim: PredictionClaim,
    workerName: string,
    errorCode: string,
  ): Promise<boolean> {
    const result = await this.pool.query<{ failed: boolean }>(
      `SELECT fail_ml_prediction_request($1, $2, $3, $4) AS failed;`,
      [claim.predictionRequestId, claim.generation, workerName, errorCode],
    );
    return result.rows[0]?.failed ?? false;
  }
}
