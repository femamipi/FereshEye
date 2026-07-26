import {
  AgentStageError,
  intelligenceStages,
  type AgentRunResult,
  type IntelligenceStage,
  type IntelligenceStageName,
  type StageContext,
} from './contracts.js';
import type { PostgresAgentRepository } from './repository.js';

type AgentRepository = Pick<
  PostgresAgentRepository,
  | 'startCycle'
  | 'claimProperties'
  | 'recordStage'
  | 'renewProperty'
  | 'completeProperty'
  | 'failProperty'
  | 'renewCycle'
  | 'finishCycle'
  | 'getCycleResult'
  | 'failCycle'
  | 'materializeAlerts'
>;

export interface AgentRunRequest {
  ingestionJobId: string;
  dataSourceId: string;
  asOf?: string;
  signal?: AbortSignal;
}

export class AutonomousAcquisitionAgent {
  private readonly stageMap: Map<string, IntelligenceStage>;

  public constructor(
    private readonly repository: AgentRepository,
    stages: readonly IntelligenceStage[],
    private readonly workerId: string,
    private readonly batchSize = 100,
    private readonly concurrency = 8,
    private readonly leaseSeconds = 300,
  ) {
    this.stageMap = new Map(stages.map((stage) => [stage.name, stage]));
    if (
      this.stageMap.size !== intelligenceStages.length ||
      intelligenceStages.some((stage) => !this.stageMap.has(stage))
    ) {
      throw new Error(
        'Autonomous agent requires exactly one executor for every intelligence stage',
      );
    }
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
      throw new RangeError('Agent batch size must be between 1 and 1000');
    }
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 50) {
      throw new RangeError('Agent concurrency must be between 1 and 50');
    }
  }

  public async run(request: AgentRunRequest): Promise<AgentRunResult> {
    const asOf = request.asOf ?? new Date().toISOString();
    if (!Number.isFinite(Date.parse(asOf))) throw new Error('Agent as-of timestamp must be valid');
    const cycle = await this.repository.startCycle(
      request.ingestionJobId,
      request.dataSourceId,
      this.workerId,
      this.leaseSeconds,
    );
    if (!cycle.acquired) {
      if (cycle.status !== 'running') {
        const [result, alerts] = await Promise.all([
          this.repository.getCycleResult(cycle.cycleId),
          this.repository.materializeAlerts(cycle.cycleId),
        ]);
        return { ...result, ...alerts };
      }
      throw new AgentStageError(
        'Agent cycle is already leased by another worker',
        'retryable',
        'cycle_already_running',
      );
    }

    let heartbeatError: unknown;
    let heartbeatInFlight: Promise<void> | null = null;
    const heartbeat = () => {
      if (heartbeatInFlight) return;
      heartbeatInFlight = this.repository
        .renewCycle(cycle.cycleId, this.workerId, cycle.leaseGeneration, this.leaseSeconds)
        .catch((error: unknown) => {
          heartbeatError = error;
        })
        .finally(() => {
          heartbeatInFlight = null;
        });
    };
    const timer = setInterval(
      heartbeat,
      Math.max(1_000, Math.floor((this.leaseSeconds * 1_000) / 3)),
    );
    try {
      while (true) {
        if (request.signal?.aborted) {
          throw new AgentStageError('Agent cycle was cancelled', 'cancelled', 'cycle_cancelled');
        }
        if (heartbeatError) throw heartbeatError;
        const work = await this.repository.claimProperties(
          cycle.cycleId,
          this.workerId,
          cycle.leaseGeneration,
          this.batchSize,
          this.leaseSeconds,
        );
        if (work.length === 0) break;
        for (let offset = 0; offset < work.length; offset += this.concurrency) {
          const chunk = work.slice(offset, offset + this.concurrency);
          const settled = await Promise.allSettled(
            chunk.map(async (item) => {
              const context: StageContext = {
                cycleId: cycle.cycleId,
                workId: item.workId,
                workLeaseGeneration: item.leaseGeneration,
                tenantId: item.tenantId,
                scoreProfileVersionId: item.scoreProfileVersionId,
                propertyId: item.propertyId,
                ingestionJobId: request.ingestionJobId,
                dataSourceId: request.dataSourceId,
                asOf,
                signal: request.signal,
              };
              let propertyHeartbeatError: unknown;
              let propertyHeartbeatInFlight: Promise<void> | null = null;
              const renewProperty = () => {
                if (propertyHeartbeatInFlight) return;
                propertyHeartbeatInFlight = this.repository
                  .renewProperty(item, this.workerId, this.leaseSeconds)
                  .catch((error: unknown) => {
                    propertyHeartbeatError = error;
                  })
                  .finally(() => {
                    propertyHeartbeatInFlight = null;
                  });
              };
              const propertyTimer = setInterval(
                renewProperty,
                Math.max(1_000, Math.floor((this.leaseSeconds * 1_000) / 3)),
              );
              let activeStage: IntelligenceStageName = intelligenceStages[0];
              try {
                let partial = false;
                let alertCandidate = false;
                for (const stageName of intelligenceStages) {
                  activeStage = stageName;
                  if (propertyHeartbeatError) throw propertyHeartbeatError;
                  const result = await this.stageMap.get(stageName)!.run(context);
                  await this.repository.recordStage(item, this.workerId, stageName, result);
                  partial ||= result.status === 'skipped';
                  if (stageName === 'rank') alertCandidate = result.output.alertCandidate === true;
                }
                await this.repository.completeProperty(
                  item,
                  this.workerId,
                  partial ? 'partial' : 'succeeded',
                  alertCandidate,
                );
              } catch (error) {
                const classified =
                  error instanceof AgentStageError
                    ? error
                    : new AgentStageError(
                        'Intelligence stage failed',
                        'retryable',
                        'stage_unavailable',
                      );
                await this.repository.failProperty(
                  item,
                  this.workerId,
                  activeStage,
                  classified.code,
                  classified.errorClass === 'retryable',
                );
                if (classified.errorClass === 'cancelled') throw classified;
                if (classified.errorClass === 'retryable') throw classified;
              } finally {
                clearInterval(propertyTimer);
                await propertyHeartbeatInFlight;
              }
              if (propertyHeartbeatError) throw propertyHeartbeatError;
            }),
          );
          const rejected = settled.find(
            (result): result is PromiseRejectedResult => result.status === 'rejected',
          );
          if (rejected) throw rejected.reason;
        }
      }
      await heartbeatInFlight;
      if (heartbeatError) throw heartbeatError;
      const result = await this.repository.finishCycle(
        cycle.cycleId,
        this.workerId,
        cycle.leaseGeneration,
      );
      const alerts = await this.repository.materializeAlerts(cycle.cycleId);
      return { ...result, ...alerts };
    } catch (error) {
      const code = error instanceof AgentStageError ? error.code : 'agent_cycle_failed';
      await this.repository
        .failCycle(cycle.cycleId, this.workerId, cycle.leaseGeneration, code)
        .catch(() => undefined);
      throw error;
    } finally {
      clearInterval(timer);
      await heartbeatInFlight;
    }
  }
}
