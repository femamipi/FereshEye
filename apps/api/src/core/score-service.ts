import type { PropertyScoreResource } from '@eagleeye/shared';
import { notFound } from '../errors.js';
import type { TenantTransactionRunner } from './database.js';

interface JsonRow {
  [key: string]: unknown;
  item: unknown;
}

export interface ScoreService {
  latest(tenantId: string, propertyId: string): Promise<PropertyScoreResource>;
}

export class PostgresScoreService implements ScoreService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async latest(tenantId: string, propertyId: string): Promise<PropertyScoreResource> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<JsonRow>(
        `SELECT jsonb_build_object(
                  'propertyScoreId', property_score_id,
                  'propertyId', property_id,
                  'modelVersionId', model_version_id,
                  'scoreProfileId', score_profile_id,
                  'unifiedScore', unified_score,
                  'undervaluationScore', undervaluation_score,
                  'distressScore', distress_score,
                  'equityScore', equity_score,
                  'marketMomentumScore', market_momentum_score,
                  'liquidityScore', liquidity_score,
                  'repairRiskScore', repair_risk_score,
                  'legalRiskScore', legal_risk_score,
                  'environmentalRiskScore', environmental_risk_score,
                  'climateRiskScore', climate_risk_score,
                  'dataConfidenceScore', data_confidence_score,
                  'urgencyScore', urgency_score,
                  'acquisitionFeasibilityScore', acquisition_feasibility_score,
                  'explanation', explanation,
                  'scoredAt', scored_at
                ) AS item
         FROM property_scores
         WHERE property_id = $1
         ORDER BY (tenant_id IS NOT NULL) DESC, scored_at DESC, property_score_id DESC
         LIMIT 1;`,
        [propertyId],
      );
      if (!result.rows[0]) {
        throw notFound('Property score not found');
      }
      return result.rows[0].item as PropertyScoreResource;
    });
  }
}
