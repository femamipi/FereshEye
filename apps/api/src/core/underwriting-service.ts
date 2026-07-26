import { z } from 'zod';
import type { UnderwritingScenarioResource } from '@eagleeye/shared';
import type { AuditRecord } from '../auth/audit.js';
import { notFound } from '../errors.js';
import type { TenantTransactionRunner } from './database.js';

const optionalMoney = z.number().nonnegative().max(1_000_000_000).nullable().optional();
const optionalMonths = z.number().int().nonnegative().max(1_200).nullable().optional();

const scenarioFields = {
  strategy: z.string().trim().min(1).max(100),
  scenarioName: z.string().trim().min(1).max(255).nullable().optional(),
  purchasePrice: optionalMoney,
  closingCosts: optionalMoney,
  repairCost: optionalMoney,
  arv: optionalMoney,
  rentMonthly: optionalMoney,
  holdingPeriodMonths: optionalMonths,
  financingAmount: optionalMoney,
  interestRate: z.number().min(0).max(10).nullable().optional(),
  loanTermMonths: optionalMonths,
  assumptions: z.record(z.string(), z.unknown()).optional(),
};

export const createUnderwritingScenarioSchema = z.object(scenarioFields);
export const updateUnderwritingScenarioSchema = z
  .object(scenarioFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export const underwritingListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  includeInactive: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});
export const scenarioIdParamsSchema = z.object({ scenarioId: z.string().uuid() });

export type CreateUnderwritingScenarioInput = z.infer<typeof createUnderwritingScenarioSchema>;
export type UpdateUnderwritingScenarioInput = z.infer<typeof updateUnderwritingScenarioSchema>;

interface JsonRow {
  [key: string]: unknown;
  item: unknown;
}

const projection = `jsonb_build_object(
  'scenarioId', scenario_id, 'propertyId', property_id, 'strategy', strategy,
  'scenarioName', scenario_name, 'purchasePrice', purchase_price,
  'closingCosts', closing_costs, 'repairCost', repair_cost, 'arv', arv,
  'rentMonthly', rent_monthly, 'holdingPeriodMonths', holding_period_months,
  'financingAmount', financing_amount, 'interestRate', interest_rate,
  'loanTermMonths', loan_term_months, 'projectedRoi', projected_roi,
  'projectedIrr', projected_irr, 'projectedNpv', projected_npv,
  'cashOnCashReturn', cash_on_cash_return, 'capRate', cap_rate, 'dscr', dscr,
  'maxAllowableOffer', max_allowable_offer, 'riskAdjustedReturn', risk_adjusted_return,
  'assumptions', assumptions, 'isActive', is_active,
  'createdAt', created_at, 'updatedAt', updated_at
)`;

async function scenario(
  client: Parameters<Parameters<TenantTransactionRunner['read']>[1]>[0],
  sql: string,
  parameters: readonly unknown[],
): Promise<UnderwritingScenarioResource> {
  const result = await client.query<JsonRow>(sql, parameters);
  if (!result.rows[0]) {
    throw notFound('Underwriting scenario not found');
  }
  return result.rows[0].item as UnderwritingScenarioResource;
}

const updateColumns: Record<keyof UpdateUnderwritingScenarioInput, string> = {
  strategy: 'strategy',
  scenarioName: 'scenario_name',
  purchasePrice: 'purchase_price',
  closingCosts: 'closing_costs',
  repairCost: 'repair_cost',
  arv: 'arv',
  rentMonthly: 'rent_monthly',
  holdingPeriodMonths: 'holding_period_months',
  financingAmount: 'financing_amount',
  interestRate: 'interest_rate',
  loanTermMonths: 'loan_term_months',
  assumptions: 'assumptions',
};

export interface UnderwritingService {
  list(
    tenantId: string,
    propertyId: string,
    limit: number,
    includeInactive: boolean,
  ): Promise<UnderwritingScenarioResource[]>;
  get(tenantId: string, scenarioId: string): Promise<UnderwritingScenarioResource>;
  create(
    propertyId: string,
    userId: string,
    input: CreateUnderwritingScenarioInput,
    audit: AuditRecord,
  ): Promise<UnderwritingScenarioResource>;
  update(
    scenarioId: string,
    input: UpdateUnderwritingScenarioInput,
    audit: AuditRecord,
  ): Promise<UnderwritingScenarioResource>;
  archive(scenarioId: string, audit: AuditRecord): Promise<void>;
}

export class PostgresUnderwritingService implements UnderwritingService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async list(
    tenantId: string,
    propertyId: string,
    limit: number,
    includeInactive: boolean,
  ): Promise<UnderwritingScenarioResource[]> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<JsonRow>(
        `SELECT ${projection} AS item FROM underwriting_scenarios
         WHERE property_id = $1 AND ($3::boolean OR is_active)
         ORDER BY updated_at DESC, scenario_id DESC LIMIT $2;`,
        [propertyId, limit, includeInactive],
      );
      return result.rows.map((row) => row.item as UnderwritingScenarioResource);
    });
  }

  public async get(tenantId: string, scenarioId: string): Promise<UnderwritingScenarioResource> {
    return this.transactions.read(tenantId, (client) =>
      scenario(
        client,
        `SELECT ${projection} AS item FROM underwriting_scenarios WHERE scenario_id = $1;`,
        [scenarioId],
      ),
    );
  }

  public async create(
    propertyId: string,
    userId: string,
    input: CreateUnderwritingScenarioInput,
    audit: AuditRecord,
  ): Promise<UnderwritingScenarioResource> {
    return this.transactions.mutate(
      audit,
      (client) =>
        scenario(
          client,
          `INSERT INTO underwriting_scenarios (
           tenant_id, property_id, created_by_user_id, strategy, scenario_name,
           purchase_price, closing_costs, repair_cost, arv, rent_monthly,
           holding_period_months, financing_amount, interest_rate, loan_term_months, assumptions
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15
         ) RETURNING ${projection} AS item;`,
          [
            audit.tenantId,
            propertyId,
            userId,
            input.strategy,
            input.scenarioName ?? null,
            input.purchasePrice ?? null,
            input.closingCosts ?? null,
            input.repairCost ?? null,
            input.arv ?? null,
            input.rentMonthly ?? null,
            input.holdingPeriodMonths ?? null,
            input.financingAmount ?? null,
            input.interestRate ?? null,
            input.loanTermMonths ?? null,
            input.assumptions ?? {},
          ],
        ),
      (created) => created.scenarioId,
    );
  }

  public async update(
    scenarioId: string,
    input: UpdateUnderwritingScenarioInput,
    audit: AuditRecord,
  ): Promise<UnderwritingScenarioResource> {
    return this.transactions.mutate(audit, (client) => {
      const entries = Object.entries(input) as Array<
        [keyof UpdateUnderwritingScenarioInput, unknown]
      >;
      const assignments = entries.map(
        ([field], index) => `${updateColumns[field]} = $${index + 2}`,
      );
      return scenario(
        client,
        `UPDATE underwriting_scenarios
         SET ${assignments.join(', ')}, updated_at = now()
         WHERE scenario_id = $1 RETURNING ${projection} AS item;`,
        [scenarioId, ...entries.map(([, value]) => value)],
      );
    });
  }

  public async archive(scenarioId: string, audit: AuditRecord): Promise<void> {
    await this.transactions.mutate(audit, async (client) => {
      const result = await client.query(
        `UPDATE underwriting_scenarios SET is_active = false, updated_at = now()
         WHERE scenario_id = $1 AND is_active;`,
        [scenarioId],
      );
      if (result.rowCount === 0) {
        throw notFound('Active underwriting scenario not found');
      }
    });
  }
}
