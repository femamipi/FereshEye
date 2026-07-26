import { describe, expect, it, vi } from 'vitest';
import {
  createPostgresIntelligenceStages,
  PostgresAgentRepository,
  PostgresIntelligenceStage,
} from './repository.js';

describe('PostgresAgentRepository', () => {
  it('maps generations without losing bigint precision', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          agent_cycle_id: 'cycle-1',
          ingestion_job_id: 'ingestion-1',
          data_source_id: 'source-1',
          lease_generation: '3',
          acquired: true,
          status: 'running',
        },
      ],
    });
    const repository = new PostgresAgentRepository({ query } as never);
    await expect(
      repository.startCycle('ingestion-1', 'source-1', 'worker-1', 300),
    ).resolves.toMatchObject({ leaseGeneration: 3 });
  });

  it('rejects an unsafe lease generation returned by PostgreSQL', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          agent_cycle_id: 'cycle-1',
          ingestion_job_id: 'ingestion-1',
          data_source_id: 'source-1',
          lease_generation: '9007199254740993',
          acquired: true,
          status: 'running',
        },
      ],
    });
    const repository = new PostgresAgentRepository({ query } as never);
    await expect(repository.startCycle('ingestion-1', 'source-1', 'worker-1', 300)).rejects.toThrow(
      'safe integer',
    );
  });

  it('maps bounded alert materialization counters', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ alerts_created: '2', leads_created: '1', deliveries_created: '3' }],
    });
    const repository = new PostgresAgentRepository({ query } as never);
    await expect(repository.materializeAlerts('cycle-1', 100)).resolves.toEqual({
      alertsCreated: 2,
      leadsCreated: 1,
      deliveriesCreated: 3,
    });
    expect(query).toHaveBeenCalledWith('SELECT * FROM materialize_agent_alerts($1, $2);', [
      'cycle-1',
      100,
    ]);
  });
});

describe('PostgresIntelligenceStage', () => {
  it('returns explicit missing-evidence reasons without fabricating an estimate', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ status: 'skipped', output: {}, reason_code: 'missing_arv' }],
    });
    const stage = new PostgresIntelligenceStage('arv', { query } as never, 'worker-1');
    await expect(
      stage.run({
        workId: 'work-1',
        workLeaseGeneration: 2,
        asOf: '2026-07-25T00:00:00Z',
      }),
    ).resolves.toEqual({
      status: 'skipped',
      output: {},
      reasonCode: 'missing_arv',
    });
    expect(query).toHaveBeenCalledWith(
      'SELECT * FROM resolve_agent_intelligence_stage($1, $2, $3, $4, $5);',
      ['work-1', 2, 'worker-1', 'arv', '2026-07-25T00:00:00Z'],
    );
    expect(createPostgresIntelligenceStages({ query } as never, 'worker-1')).toHaveLength(9);
  });
});
