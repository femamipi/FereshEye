import type { Pool } from 'pg';
import type { RenovationEstimate, RepairCostCatalog, VisionModelOutput } from './contracts.js';

export class PostgresVisionRepository {
  public constructor(private readonly pool: Pick<Pool, 'query'>) {}

  public async persistAnalysis(output: VisionModelOutput, idempotencyKey: string): Promise<string> {
    const findings = output.image.findings.map((finding) => ({
      category: finding.category,
      scope_key: finding.scopeKey,
      severity_score: finding.severity,
      confidence_score: finding.confidence,
      quantity: finding.quantity,
      bounding_box: finding.boundingBox ?? null,
      evidence: finding.evidence ?? null,
    }));
    const result = await this.pool.query<{ vision_analysis_id: string }>(
      `SELECT persist_vision_analysis($1, $2, $3, $4, $5, $6, $7)
         AS vision_analysis_id;`,
      [
        output.image.imageId,
        output.modelVersionId,
        output.schemaVersion,
        output.image.view,
        output.image.qualityScore,
        JSON.stringify(findings),
        idempotencyKey,
      ],
    );
    const id = result.rows[0]?.vision_analysis_id;
    if (!id) throw new Error('Vision analysis persistence returned no identifier');
    return id;
  }

  public async persistEstimate(
    estimate: RenovationEstimate,
    modelVersionId: string,
    catalogId: string,
    estimateDate: string,
    analysisIds: readonly string[],
    idempotencyKey: string,
  ): Promise<string> {
    const result = await this.pool.query<{ vision_renovation_estimate_id: string }>(
      `SELECT persist_vision_renovation_estimate(
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
       ) AS vision_renovation_estimate_id;`,
      [
        estimate.propertyId,
        modelVersionId,
        catalogId,
        estimateDate,
        estimate.estimate,
        estimate.low,
        estimate.high,
        estimate.confidence,
        estimate.riskLevel,
        estimate.humanReviewRequired,
        JSON.stringify(estimate.reviewReasons),
        estimate.viewCoverage,
        JSON.stringify(estimate.breakdown),
        estimate.explanation,
        JSON.stringify(analysisIds),
        idempotencyKey,
      ],
    );
    const id = result.rows[0]?.vision_renovation_estimate_id;
    if (!id) throw new Error('Vision estimate persistence returned no identifier');
    return id;
  }

  public async registerCatalog(
    catalog: RepairCostCatalog,
    sourceDescription: string,
  ): Promise<string> {
    const items = catalog.items.map((item) => ({
      category: item.category,
      cost_basis: item.basis,
      low_unit_cost: item.lowUnitCost,
      base_unit_cost: item.baseUnitCost,
      high_unit_cost: item.highUnitCost,
    }));
    const result = await this.pool.query<{ vision_cost_catalog_id: string }>(
      `SELECT register_vision_cost_catalog($1, $2, $3, $4, $5)
         AS vision_cost_catalog_id;`,
      [
        catalog.catalogVersion,
        catalog.stateCode,
        catalog.effectiveDate,
        sourceDescription,
        JSON.stringify(items),
      ],
    );
    const id = result.rows[0]?.vision_cost_catalog_id;
    if (!id) throw new Error('Vision cost catalog registration returned no identifier');
    return id;
  }

  public async activateCatalog(catalogId: string): Promise<boolean> {
    const result = await this.pool.query<{ activated: boolean }>(
      'SELECT activate_vision_cost_catalog($1) AS activated;',
      [catalogId],
    );
    return result.rows[0]?.activated === true;
  }

  public async recordReview(
    estimateId: string,
    decision: 'confirmed' | 'corrected' | 'rejected' | 'inspection_required',
    correctedEstimate: number | null,
    correctedBreakdown: unknown[] | null,
    notes: string | null,
    userId: string,
  ): Promise<string> {
    const result = await this.pool.query<{ vision_review_decision_id: string }>(
      `SELECT record_vision_review($1, $2, $3, $4, $5, $6)
         AS vision_review_decision_id;`,
      [
        estimateId,
        decision,
        correctedEstimate,
        correctedBreakdown === null ? null : JSON.stringify(correctedBreakdown),
        notes,
        userId,
      ],
    );
    const id = result.rows[0]?.vision_review_decision_id;
    if (!id) throw new Error('Vision review persistence returned no identifier');
    return id;
  }
}
