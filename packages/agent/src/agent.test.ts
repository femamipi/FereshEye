import { describe, expect, it, vi } from 'vitest';
import { AutonomousAcquisitionAgent } from './agent.js';
import { AgentStageError, intelligenceStages, type IntelligenceStage } from './contracts.js';

function repository(workCount = 1) {
  let claims = 0;
  return {
    startCycle: vi.fn().mockResolvedValue({
      cycleId: 'cycle-1',
      ingestionJobId: 'ingestion-1',
      dataSourceId: 'source-1',
      leaseGeneration: 1,
      acquired: true,
      status: 'running',
    }),
    claimProperties: vi.fn(async () =>
      claims++ === 0
        ? Array.from({ length: workCount }, (_, index) => ({
            workId: `work-${index}`,
            cycleId: 'cycle-1',
            tenantId: `tenant-${index}`,
            scoreProfileVersionId: `profile-version-${index}`,
            propertyId: `property-${index}`,
            leaseGeneration: 1,
          }))
        : [],
    ),
    recordStage: vi.fn(),
    renewProperty: vi.fn().mockResolvedValue(undefined),
    completeProperty: vi.fn(),
    failProperty: vi.fn(),
    renewCycle: vi.fn(),
    finishCycle: vi.fn().mockResolvedValue({
      cycleId: 'cycle-1',
      status: 'succeeded',
      propertiesRead: workCount,
      propertiesSucceeded: workCount,
      propertiesPartial: 0,
      propertiesFailed: 0,
      alertCandidates: workCount,
    }),
    getCycleResult: vi.fn(),
    materializeAlerts: vi.fn().mockResolvedValue({
      alertsCreated: workCount,
      leadsCreated: workCount,
      deliveriesCreated: 0,
    }),
    failCycle: vi.fn().mockResolvedValue(undefined),
  };
}

function stages(
  override?: Partial<Record<(typeof intelligenceStages)[number], IntelligenceStage['run']>>,
): IntelligenceStage[] {
  return intelligenceStages.map((name) => ({
    name,
    run:
      override?.[name] ??
      vi.fn().mockResolvedValue({
        status: 'succeeded',
        output: name === 'rank' ? { alertCandidate: true } : { evidenceId: `${name}-1` },
      }),
  }));
}

describe('AutonomousAcquisitionAgent', () => {
  it('runs every intelligence stage in order and completes bounded property work', async () => {
    const repo = repository(2);
    const executors = stages();
    const agent = new AutonomousAcquisitionAgent(repo as never, executors, 'worker-1', 10, 2, 30);
    await expect(
      agent.run({ ingestionJobId: 'ingestion-1', dataSourceId: 'source-1' }),
    ).resolves.toMatchObject({ propertiesSucceeded: 2 });
    expect(repo.recordStage).toHaveBeenCalledTimes(intelligenceStages.length * 2);
    expect(repo.completeProperty).toHaveBeenCalledTimes(2);
    expect(executors[0]!.run).toHaveBeenCalledBefore(executors.at(-1)!.run as never);
  });

  it('marks skipped evidence partial while retaining the full stage audit', async () => {
    const repo = repository();
    const agent = new AutonomousAcquisitionAgent(
      repo as never,
      stages({
        renovation: vi
          .fn()
          .mockResolvedValue({ status: 'skipped', reasonCode: 'no_images', output: {} }),
      }),
      'worker-1',
    );
    await agent.run({ ingestionJobId: 'ingestion-1', dataSourceId: 'source-1' });
    expect(repo.completeProperty).toHaveBeenCalledWith(
      expect.anything(),
      'worker-1',
      'partial',
      true,
    );
  });

  it('records retryable failures and propagates them to durable job retry handling', async () => {
    const repo = repository();
    const failure = new AgentStageError('model unavailable', 'retryable', 'model_unavailable');
    const agent = new AutonomousAcquisitionAgent(
      repo as never,
      stages({ score: vi.fn().mockRejectedValue(failure) }),
      'worker-1',
    );
    await expect(
      agent.run({ ingestionJobId: 'ingestion-1', dataSourceId: 'source-1' }),
    ).rejects.toBe(failure);
    expect(repo.failProperty).toHaveBeenCalledWith(
      expect.anything(),
      'worker-1',
      'score',
      'model_unavailable',
      true,
    );
    expect(repo.finishCycle).not.toHaveBeenCalled();
    expect(repo.failCycle).toHaveBeenCalledWith('cycle-1', 'worker-1', 1, 'model_unavailable');
  });

  it('returns the durable result for an already completed idempotent cycle', async () => {
    const repo = repository();
    repo.startCycle.mockResolvedValue({
      cycleId: 'cycle-1',
      ingestionJobId: 'ingestion-1',
      dataSourceId: 'source-1',
      leaseGeneration: 2,
      acquired: false,
      status: 'succeeded',
    });
    repo.getCycleResult.mockResolvedValue({
      cycleId: 'cycle-1',
      status: 'succeeded',
      propertiesRead: 1,
      propertiesSucceeded: 1,
      propertiesPartial: 0,
      propertiesFailed: 0,
      alertCandidates: 1,
      alertsCreated: 0,
      leadsCreated: 0,
      deliveriesCreated: 0,
    });
    const agent = new AutonomousAcquisitionAgent(repo as never, stages(), 'worker-1');
    await expect(
      agent.run({ ingestionJobId: 'ingestion-1', dataSourceId: 'source-1' }),
    ).resolves.toMatchObject({ status: 'succeeded' });
    expect(repo.claimProperties).not.toHaveBeenCalled();
    expect(repo.materializeAlerts).toHaveBeenCalledWith('cycle-1');
  });
});
