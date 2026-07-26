export const intelligenceStages = [
  'arv',
  'renovation',
  'rental',
  'returns',
  'competition',
  'market_trend',
  'risk',
  'score',
  'rank',
] as const;

export type IntelligenceStageName = (typeof intelligenceStages)[number];

export interface AgentCycle {
  cycleId: string;
  ingestionJobId: string;
  dataSourceId: string;
  leaseGeneration: number;
  acquired: boolean;
  status: 'running' | 'succeeded' | 'partial' | 'failed';
}

export interface AgentPropertyWork {
  workId: string;
  cycleId: string;
  tenantId: string;
  scoreProfileVersionId: string;
  propertyId: string;
  leaseGeneration: number;
}

export interface StageContext {
  cycleId: string;
  workId: string;
  workLeaseGeneration: number;
  tenantId: string;
  scoreProfileVersionId: string;
  propertyId: string;
  ingestionJobId: string;
  dataSourceId: string;
  asOf: string;
  signal?: AbortSignal;
}

export interface StageResult {
  status: 'succeeded' | 'skipped';
  output: Record<string, unknown>;
  reasonCode?: string;
}

export interface IntelligenceStage {
  name: IntelligenceStageName;
  run(context: StageContext): Promise<StageResult>;
}

export interface AgentRunResult {
  cycleId: string;
  status: 'succeeded' | 'partial';
  propertiesRead: number;
  propertiesSucceeded: number;
  propertiesPartial: number;
  propertiesFailed: number;
  alertCandidates: number;
  alertsCreated: number;
  leadsCreated: number;
  deliveriesCreated: number;
}

export type AgentErrorClass = 'retryable' | 'terminal' | 'cancelled';

export class AgentStageError extends Error {
  public constructor(
    message: string,
    public readonly errorClass: AgentErrorClass,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'AgentStageError';
  }
}
