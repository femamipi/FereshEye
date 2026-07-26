import type { AcquisitionRunner } from '@eagleeye/acquisition';
import type { NormalizationRunResult } from '@eagleeye/normalization';
import type { SpatialEnrichmentResult } from '@eagleeye/gis';

type AcquisitionRequest = Parameters<AcquisitionRunner['run']>[0];
type AcquisitionResult = Awaited<ReturnType<AcquisitionRunner['run']>>;

export interface AcquisitionStage {
  run(request: AcquisitionRequest): Promise<AcquisitionResult>;
}

export interface NormalizationStage {
  run(input: {
    ingestionJobId: string;
    dataSourceId: string;
    signal?: AbortSignal;
  }): Promise<NormalizationRunResult>;
}

export interface SpatialStage {
  run(input: {
    ingestionJobId: string;
    dataSourceId: string;
    signal?: AbortSignal;
  }): Promise<SpatialEnrichmentResult>;
}

export interface AutonomousStage {
  run(input: {
    ingestionJobId: string;
    dataSourceId: string;
    signal?: AbortSignal;
  }): Promise<unknown>;
}

function observe<T>(callback: (result: T) => void, result: T): void {
  try {
    callback(result);
  } catch {
    // Observability must never change durable processing outcomes.
  }
}

export function createAcquisitionNormalizationPipeline(
  acquisition: AcquisitionStage,
  normalization: NormalizationStage,
  onNormalized: (result: NormalizationRunResult) => void = () => undefined,
): AcquisitionStage {
  return {
    async run(request) {
      const result = await acquisition.run(request);
      const normalized = await normalization.run({
        ingestionJobId: result.ingestionJobId,
        dataSourceId: request.dataSourceId,
        signal: request.signal,
      });
      observe(onNormalized, normalized);
      return result;
    },
  };
}

export function createAcquisitionIntelligencePipeline(
  acquisition: AcquisitionStage,
  normalization: NormalizationStage,
  spatial: SpatialStage,
  onNormalized: (result: NormalizationRunResult) => void = () => undefined,
  onSpatial: (result: SpatialEnrichmentResult) => void = () => undefined,
): AcquisitionStage {
  return {
    async run(request) {
      const result = await acquisition.run(request);
      const normalized = await normalization.run({
        ingestionJobId: result.ingestionJobId,
        dataSourceId: request.dataSourceId,
        signal: request.signal,
      });
      observe(onNormalized, normalized);
      const enriched = await spatial.run({
        ingestionJobId: result.ingestionJobId,
        dataSourceId: request.dataSourceId,
        signal: request.signal,
      });
      observe(onSpatial, enriched);
      return result;
    },
  };
}

export function createAutonomousAcquisitionPipeline(
  acquisition: AcquisitionStage,
  normalization: NormalizationStage,
  spatial: SpatialStage,
  agent: AutonomousStage,
  onNormalized: (result: NormalizationRunResult) => void = () => undefined,
  onSpatial: (result: SpatialEnrichmentResult) => void = () => undefined,
  onAgentCompleted: (result: unknown) => void = () => undefined,
): AcquisitionStage {
  return {
    async run(request) {
      const result = await acquisition.run(request);
      const normalized = await normalization.run({
        ingestionJobId: result.ingestionJobId,
        dataSourceId: request.dataSourceId,
        signal: request.signal,
      });
      observe(onNormalized, normalized);
      const enriched = await spatial.run({
        ingestionJobId: result.ingestionJobId,
        dataSourceId: request.dataSourceId,
        signal: request.signal,
      });
      observe(onSpatial, enriched);
      const agentResult = await agent.run({
        ingestionJobId: result.ingestionJobId,
        dataSourceId: request.dataSourceId,
        signal: request.signal,
      });
      observe(onAgentCompleted, agentResult);
      return result;
    },
  };
}
