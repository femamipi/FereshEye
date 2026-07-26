import {
  spatialEnrichmentCountersSchema,
  spatialEnrichmentRequestSchema,
  spatialAsOfDateSchema,
  type SpatialEnrichmentCounters,
} from './contracts.js';
import type { SpatialRepository } from './repository.js';

type RunnerRepository = Pick<
  SpatialRepository,
  | 'startRun'
  | 'renewLease'
  | 'listPropertyIds'
  | 'enrichCoordinates'
  | 'assignNeighborhoods'
  | 'assignSchools'
  | 'calculateCrimeStatistics'
  | 'enrichEnvironmentalRisks'
  | 'finishRun'
>;

export interface SpatialEnrichmentResult extends SpatialEnrichmentCounters {
  spatialEnrichmentRunId: string;
  status: 'succeeded' | 'already_succeeded';
  asOfDate: string;
}

export class SpatialEnrichmentLeaseConflictError extends Error {
  public constructor(runId: string) {
    super(`Spatial enrichment run ${runId} is leased by another worker`);
    this.name = 'SpatialEnrichmentLeaseConflictError';
  }
}

export class SpatialRunner {
  public constructor(
    private readonly repository: RunnerRepository,
    private readonly workerId: string,
    private readonly batchSize = 250,
    private readonly leaseSeconds = 300,
  ) {
    spatialEnrichmentRequestSchema
      .pick({ workerId: true, batchSize: true })
      .parse({ workerId, batchSize });
    if (leaseSeconds < 30 || leaseSeconds > 3_600) {
      throw new RangeError('Spatial enrichment lease must be between 30 and 3600 seconds');
    }
  }

  public async run(input: {
    ingestionJobId: string;
    dataSourceId: string;
    asOfDate?: string;
    signal?: AbortSignal;
  }): Promise<SpatialEnrichmentResult> {
    const asOfDate = spatialAsOfDateSchema.parse(
      input.asOfDate ?? new Date().toISOString().slice(0, 10),
    );
    const state = await this.repository.startRun({
      ingestionJobId: input.ingestionJobId,
      dataSourceId: input.dataSourceId,
      workerId: this.workerId,
      leaseSeconds: this.leaseSeconds,
    });
    const counters = emptyCounters();
    if (!state.acquired) {
      if (state.status !== 'succeeded') {
        throw new SpatialEnrichmentLeaseConflictError(state.runId);
      }
      return {
        spatialEnrichmentRunId: state.runId,
        status: 'already_succeeded',
        asOfDate,
        ...counters,
      };
    }

    let cursor: string | null = null;
    let heartbeatError: unknown;
    let heartbeatInFlight = Promise.resolve();
    const heartbeat = setInterval(
      () => {
        heartbeatInFlight = heartbeatInFlight
          .then(() =>
            this.repository.renewLease(
              state.runId,
              this.workerId,
              state.leaseGeneration,
              this.leaseSeconds,
            ),
          )
          .catch((error: unknown) => {
            heartbeatError = error;
          });
      },
      Math.max(1_000, Math.floor((this.leaseSeconds * 1_000) / 3)),
    );
    heartbeat.unref?.();
    const assertLease = async (): Promise<void> => {
      await heartbeatInFlight;
      if (heartbeatError) throw heartbeatError;
    };

    try {
      while (true) {
        input.signal?.throwIfAborted();
        await assertLease();
        const propertyIds = await this.repository.listPropertyIds(
          state.runId,
          this.workerId,
          state.leaseGeneration,
          input.ingestionJobId,
          cursor,
          this.batchSize,
        );
        if (propertyIds.length === 0) break;

        counters.propertiesRead += propertyIds.length;
        const coordinates = await this.repository.enrichCoordinates(
          state.runId,
          this.workerId,
          state.leaseGeneration,
          propertyIds,
        );
        counters.coordinatesUpdated += coordinates.canonicalUpdated;
        await assertLease();
        counters.neighborhoodsAssigned += await this.repository.assignNeighborhoods(
          state.runId,
          this.workerId,
          state.leaseGeneration,
          propertyIds,
        );
        counters.schoolsAssigned += await this.repository.assignSchools(
          state.runId,
          this.workerId,
          state.leaseGeneration,
          propertyIds,
          asOfDate,
        );
        await assertLease();
        counters.crimeStatisticsUpdated += await this.repository.calculateCrimeStatistics(
          state.runId,
          this.workerId,
          state.leaseGeneration,
          propertyIds,
          asOfDate,
        );
        const risks = await this.repository.enrichEnvironmentalRisks(
          state.runId,
          this.workerId,
          state.leaseGeneration,
          propertyIds,
          asOfDate,
        );
        counters.floodRisksUpdated += risks.floodRisksUpdated;
        counters.hazardExposuresUpdated += risks.hazardExposuresUpdated;
        counters.environmentalRisksUpdated += risks.environmentalRisksUpdated;
        cursor = propertyIds.at(-1) ?? cursor;
      }

      await assertLease();
      await this.repository.finishRun(
        state.runId,
        this.workerId,
        state.leaseGeneration,
        'succeeded',
        counters,
      );
      return {
        spatialEnrichmentRunId: state.runId,
        status: 'succeeded',
        asOfDate,
        ...spatialEnrichmentCountersSchema.parse(counters),
      };
    } catch (error) {
      await this.repository
        .finishRun(
          state.runId,
          this.workerId,
          state.leaseGeneration,
          'failed',
          counters,
          error instanceof Error ? error.name : 'UnknownSpatialEnrichmentError',
        )
        .catch(() => undefined);
      throw error;
    } finally {
      clearInterval(heartbeat);
      await heartbeatInFlight;
    }
  }
}

function emptyCounters(): SpatialEnrichmentCounters {
  return {
    propertiesRead: 0,
    coordinatesUpdated: 0,
    neighborhoodsAssigned: 0,
    schoolsAssigned: 0,
    crimeStatisticsUpdated: 0,
    floodRisksUpdated: 0,
    hazardExposuresUpdated: 0,
    environmentalRisksUpdated: 0,
  };
}
