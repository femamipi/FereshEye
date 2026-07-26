import type { Pool } from 'pg';
import type {
  AgentCycle,
  AgentPropertyWork,
  AgentRunResult,
  IntelligenceStageName,
  StageResult,
} from './contracts.js';

interface CycleRow {
  agent_cycle_id: string;
  ingestion_job_id: string;
  data_source_id: string;
  lease_generation: string | number;
  acquired: boolean;
  status: AgentCycle['status'];
}

interface WorkRow {
  agent_property_work_id: string;
  agent_cycle_id: string;
  tenant_id: string;
  score_profile_version_id: string;
  property_id: string;
  lease_generation: string | number;
}

function safeGeneration(value: string | number): number {
  const generation = Number(value);
  if (!Number.isSafeInteger(generation) || generation < 1) {
    throw new Error('Agent lease generation exceeds the safe integer range');
  }
  return generation;
}

export class PostgresAgentRepository {
  public constructor(private readonly pool: Pick<Pool, 'query'>) {}

  public async startCycle(
    ingestionJobId: string,
    dataSourceId: string,
    workerId: string,
    leaseSeconds: number,
  ): Promise<AgentCycle> {
    const result = await this.pool.query<CycleRow>(
      'SELECT * FROM start_agent_cycle($1, $2, $3, $4);',
      [ingestionJobId, dataSourceId, workerId, leaseSeconds],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Agent cycle start returned no state');
    return {
      cycleId: row.agent_cycle_id,
      ingestionJobId: row.ingestion_job_id,
      dataSourceId: row.data_source_id,
      leaseGeneration: safeGeneration(row.lease_generation),
      acquired: row.acquired,
      status: row.status,
    };
  }

  public async claimProperties(
    cycleId: string,
    workerId: string,
    cycleGeneration: number,
    limit: number,
    leaseSeconds: number,
  ): Promise<AgentPropertyWork[]> {
    const result = await this.pool.query<WorkRow>(
      'SELECT * FROM claim_agent_property_work($1, $2, $3, $4, $5);',
      [cycleId, workerId, cycleGeneration, limit, leaseSeconds],
    );
    return result.rows.map((row) => ({
      workId: row.agent_property_work_id,
      cycleId: row.agent_cycle_id,
      tenantId: row.tenant_id,
      scoreProfileVersionId: row.score_profile_version_id,
      propertyId: row.property_id,
      leaseGeneration: safeGeneration(row.lease_generation),
    }));
  }

  public async recordStage(
    work: AgentPropertyWork,
    workerId: string,
    stage: IntelligenceStageName,
    result: StageResult,
  ): Promise<void> {
    await this.pool.query('SELECT record_agent_stage($1, $2, $3, $4, $5, $6);', [
      work.workId,
      work.leaseGeneration,
      workerId,
      stage,
      result.status,
      result.output,
    ]);
  }

  public async renewProperty(
    work: AgentPropertyWork,
    workerId: string,
    leaseSeconds: number,
  ): Promise<void> {
    const result = await this.pool.query<{ renewed: boolean }>(
      'SELECT renew_agent_property_work($1, $2, $3, $4) AS renewed;',
      [work.workId, work.leaseGeneration, workerId, leaseSeconds],
    );
    if (!result.rows[0]?.renewed) throw new Error('Agent property lease was lost');
  }

  public async completeProperty(
    work: AgentPropertyWork,
    workerId: string,
    status: 'succeeded' | 'partial',
    alertCandidate: boolean,
  ): Promise<void> {
    await this.pool.query('SELECT complete_agent_property_work($1, $2, $3, $4, $5);', [
      work.workId,
      work.leaseGeneration,
      workerId,
      status,
      alertCandidate,
    ]);
  }

  public async failProperty(
    work: AgentPropertyWork,
    workerId: string,
    stage: IntelligenceStageName,
    errorCode: string,
    retryable: boolean,
  ): Promise<void> {
    await this.pool.query('SELECT fail_agent_property_work($1, $2, $3, $4, $5, $6);', [
      work.workId,
      work.leaseGeneration,
      workerId,
      stage,
      errorCode,
      retryable,
    ]);
  }

  public async renewCycle(
    cycleId: string,
    workerId: string,
    generation: number,
    leaseSeconds: number,
  ): Promise<void> {
    const result = await this.pool.query<{ renewed: boolean }>(
      'SELECT renew_agent_cycle($1, $2, $3, $4) AS renewed;',
      [cycleId, generation, workerId, leaseSeconds],
    );
    if (!result.rows[0]?.renewed) throw new Error('Agent cycle lease was lost');
  }

  public async getCycleResult(cycleId: string): Promise<AgentRunResult> {
    const result = await this.pool.query<{
      status: 'succeeded' | 'partial';
      properties_read: string | number;
      properties_succeeded: string | number;
      properties_partial: string | number;
      properties_failed: string | number;
      alert_candidates: string | number;
    }>('SELECT * FROM get_agent_cycle_result($1);', [cycleId]);
    const row = result.rows[0];
    if (!row) throw new Error('Completed agent cycle result was not found');
    return mapResult(cycleId, row);
  }

  public async finishCycle(
    cycleId: string,
    workerId: string,
    generation: number,
  ): Promise<AgentRunResult> {
    const result = await this.pool.query<{
      status: 'succeeded' | 'partial';
      properties_read: string | number;
      properties_succeeded: string | number;
      properties_partial: string | number;
      properties_failed: string | number;
      alert_candidates: string | number;
    }>('SELECT * FROM finish_agent_cycle($1, $2, $3);', [cycleId, generation, workerId]);
    const row = result.rows[0];
    if (!row) throw new Error('Agent cycle completion returned no result');
    return mapResult(cycleId, row);
  }

  public async failCycle(
    cycleId: string,
    workerId: string,
    generation: number,
    errorCode: string,
  ): Promise<void> {
    await this.pool.query('SELECT fail_agent_cycle($1, $2, $3, $4);', [
      cycleId,
      generation,
      workerId,
      errorCode,
    ]);
  }

  public async materializeAlerts(
    cycleId: string,
    limit = 1_000,
  ): Promise<{ alertsCreated: number; leadsCreated: number; deliveriesCreated: number }> {
    const result = await this.pool.query<{
      alerts_created: string | number;
      leads_created: string | number;
      deliveries_created: string | number;
    }>('SELECT * FROM materialize_agent_alerts($1, $2);', [cycleId, limit]);
    const row = result.rows[0];
    if (!row) throw new Error('Agent alert materialization returned no result');
    return {
      alertsCreated: Number(row.alerts_created),
      leadsCreated: Number(row.leads_created),
      deliveriesCreated: Number(row.deliveries_created),
    };
  }
}

export class PostgresIntelligenceStage {
  public constructor(
    public readonly name: IntelligenceStageName,
    private readonly pool: Pick<Pool, 'query'>,
    private readonly workerId: string,
  ) {}

  public async run(context: {
    workId: string;
    workLeaseGeneration: number;
    asOf: string;
  }): Promise<StageResult> {
    const result = await this.pool.query<{
      status: StageResult['status'];
      output: Record<string, unknown>;
      reason_code: string | null;
    }>('SELECT * FROM resolve_agent_intelligence_stage($1, $2, $3, $4, $5);', [
      context.workId,
      context.workLeaseGeneration,
      this.workerId,
      this.name,
      context.asOf,
    ]);
    const row = result.rows[0];
    if (!row) throw new Error(`Agent stage ${this.name} returned no result`);
    return {
      status: row.status,
      output: row.output,
      ...(row.reason_code ? { reasonCode: row.reason_code } : {}),
    };
  }
}

export function createPostgresIntelligenceStages(
  pool: Pick<Pool, 'query'>,
  workerId: string,
): PostgresIntelligenceStage[] {
  const stages: IntelligenceStageName[] = [
    'arv',
    'renovation',
    'rental',
    'returns',
    'competition',
    'market_trend',
    'risk',
    'score',
    'rank',
  ];
  return stages.map((stage) => new PostgresIntelligenceStage(stage, pool, workerId));
}

function mapResult(
  cycleId: string,
  row: {
    status: 'succeeded' | 'partial';
    properties_read: string | number;
    properties_succeeded: string | number;
    properties_partial: string | number;
    properties_failed: string | number;
    alert_candidates: string | number;
  },
): AgentRunResult {
  return {
    cycleId,
    status: row.status,
    propertiesRead: Number(row.properties_read),
    propertiesSucceeded: Number(row.properties_succeeded),
    propertiesPartial: Number(row.properties_partial),
    propertiesFailed: Number(row.properties_failed),
    alertCandidates: Number(row.alert_candidates),
    alertsCreated: 0,
    leadsCreated: 0,
    deliveriesCreated: 0,
  };
}
