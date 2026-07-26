import { z } from 'zod';
import type { RiskAssessmentResource } from '@eagleeye/shared';
import type { AuditRecord } from '../auth/audit.js';
import { notFound } from '../errors.js';
import type { TenantTransactionRunner } from './database.js';

const riskScore = z.number().min(0).max(100);
const optionalRiskScore = riskScore.nullable().optional();

export const createRiskAssessmentSchema = z.object({
  modelVersionId: z.string().uuid().nullable().optional(),
  overallRiskScore: riskScore,
  marketRiskScore: optionalRiskScore,
  valuationRiskScore: optionalRiskScore,
  repairRiskScore: optionalRiskScore,
  titleRiskScore: optionalRiskScore,
  legalRiskScore: optionalRiskScore,
  environmentalRiskScore: optionalRiskScore,
  climateRiskScore: optionalRiskScore,
  insuranceRiskScore: optionalRiskScore,
  liquidityRiskScore: optionalRiskScore,
  financingRiskScore: optionalRiskScore,
  dataQualityRiskScore: optionalRiskScore,
  complianceRiskScore: optionalRiskScore,
  explanation: z.record(z.string(), z.unknown()).nullable().optional(),
});
export const riskListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export const riskAssessmentIdParamsSchema = z.object({
  riskAssessmentId: z.string().uuid(),
});

export type CreateRiskAssessmentInput = z.infer<typeof createRiskAssessmentSchema>;

interface JsonRow {
  [key: string]: unknown;
  item: unknown;
}

const projection = `jsonb_build_object(
  'riskAssessmentId', assessment.risk_assessment_id,
  'propertyId', assessment.property_id,
  'modelVersionId', assessment.model_version_id,
  'overallRiskScore', assessment.overall_risk_score,
  'marketRiskScore', assessment.market_risk_score,
  'valuationRiskScore', assessment.valuation_risk_score,
  'repairRiskScore', assessment.repair_risk_score,
  'titleRiskScore', assessment.title_risk_score,
  'legalRiskScore', assessment.legal_risk_score,
  'environmentalRiskScore', assessment.environmental_risk_score,
  'climateRiskScore', assessment.climate_risk_score,
  'insuranceRiskScore', assessment.insurance_risk_score,
  'liquidityRiskScore', assessment.liquidity_risk_score,
  'financingRiskScore', assessment.financing_risk_score,
  'dataQualityRiskScore', assessment.data_quality_risk_score,
  'complianceRiskScore', assessment.compliance_risk_score,
  'explanation', assessment.explanation,
  'factors', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'riskFactorId', factor.risk_factor_id,
      'riskCategory', factor.risk_category,
      'riskFactor', factor.risk_factor,
      'severity', factor.severity,
      'confidenceScore', factor.confidence_score,
      'evidence', factor.evidence,
      'mitigationRecommendation', factor.mitigation_recommendation,
      'createdAt', factor.created_at
    ) ORDER BY factor.created_at, factor.risk_factor_id)
    FROM risk_factors AS factor
    WHERE factor.risk_assessment_id = assessment.risk_assessment_id
  ), '[]'::jsonb),
  'assessedAt', assessment.assessed_at
)`;

async function one(
  client: Parameters<Parameters<TenantTransactionRunner['read']>[1]>[0],
  sql: string,
  parameters: readonly unknown[],
): Promise<RiskAssessmentResource> {
  const result = await client.query<JsonRow>(sql, parameters);
  if (!result.rows[0]) {
    throw notFound('Risk assessment not found');
  }
  return result.rows[0].item as RiskAssessmentResource;
}

export interface RiskService {
  list(tenantId: string, propertyId: string, limit: number): Promise<RiskAssessmentResource[]>;
  get(tenantId: string, riskAssessmentId: string): Promise<RiskAssessmentResource>;
  create(
    propertyId: string,
    input: CreateRiskAssessmentInput,
    audit: AuditRecord,
  ): Promise<RiskAssessmentResource>;
}

export class PostgresRiskService implements RiskService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async list(
    tenantId: string,
    propertyId: string,
    limit: number,
  ): Promise<RiskAssessmentResource[]> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<JsonRow>(
        `SELECT ${projection} AS item
         FROM risk_assessments AS assessment
         WHERE assessment.property_id = $1
         ORDER BY assessment.assessed_at DESC, assessment.risk_assessment_id DESC
         LIMIT $2;`,
        [propertyId, limit],
      );
      return result.rows.map((row) => row.item as RiskAssessmentResource);
    });
  }

  public async get(tenantId: string, riskAssessmentId: string): Promise<RiskAssessmentResource> {
    return this.transactions.read(tenantId, (client) =>
      one(
        client,
        `SELECT ${projection} AS item
         FROM risk_assessments AS assessment
         WHERE assessment.risk_assessment_id = $1;`,
        [riskAssessmentId],
      ),
    );
  }

  public async create(
    propertyId: string,
    input: CreateRiskAssessmentInput,
    audit: AuditRecord,
  ): Promise<RiskAssessmentResource> {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const inserted = await client.query<{ risk_assessment_id: string }>(
          `INSERT INTO risk_assessments (
           tenant_id, property_id, model_version_id, overall_risk_score,
           market_risk_score, valuation_risk_score, repair_risk_score,
           title_risk_score, legal_risk_score, environmental_risk_score,
           climate_risk_score, insurance_risk_score, liquidity_risk_score,
           financing_risk_score, data_quality_risk_score, compliance_risk_score, explanation
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
         ) RETURNING risk_assessment_id;`,
          [
            audit.tenantId,
            propertyId,
            input.modelVersionId ?? null,
            input.overallRiskScore,
            input.marketRiskScore ?? null,
            input.valuationRiskScore ?? null,
            input.repairRiskScore ?? null,
            input.titleRiskScore ?? null,
            input.legalRiskScore ?? null,
            input.environmentalRiskScore ?? null,
            input.climateRiskScore ?? null,
            input.insuranceRiskScore ?? null,
            input.liquidityRiskScore ?? null,
            input.financingRiskScore ?? null,
            input.dataQualityRiskScore ?? null,
            input.complianceRiskScore ?? null,
            input.explanation ?? null,
          ],
        );
        return one(
          client,
          `SELECT ${projection} AS item
         FROM risk_assessments AS assessment
         WHERE assessment.risk_assessment_id = $1;`,
          [inserted.rows[0]!.risk_assessment_id],
        );
      },
      (assessment) => assessment.riskAssessmentId,
    );
  }
}
