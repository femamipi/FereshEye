import type { Pool } from 'pg';
import type {
  ComparableCandidate,
  EstimateResult,
  OfferRecommendation,
  RentalComparable,
} from './contracts.js';

interface SaleCandidateRow {
  property_id: string;
  source_id: string;
  event_date: string | Date;
  price: string | number;
  distance_miles: string | number;
  property_type: string;
  living_area_sqft: number | null;
  bedrooms: string | number | null;
  bathrooms: string | number | null;
  year_built: number | null;
}

interface RentalCandidateRow {
  property_id: string;
  source_id: string;
  observed_at: string | Date;
  monthly_rent: string | number;
  distance_miles: string | number;
  property_type: string;
  living_area_sqft: number | null;
  bedrooms: string | number | null;
  bathrooms: string | number | null;
}

function dateOnly(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Database returned an invalid date');
  return date.toISOString().slice(0, 10);
}

function finiteNumber(value: string | number, field: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Database returned invalid ${field}`);
  return parsed;
}

function nullableNumber(value: string | number | null, field: string): number | null {
  return value === null ? null : finiteNumber(value, field);
}

function comparableEvidence(result: EstimateResult): Array<Record<string, unknown>> {
  return result.comparables.map((comparable, index) => {
    if (!comparable.sourceId) {
      throw new Error('Comparable source identifiers are required for persistence');
    }
    return {
      property_id: comparable.propertyId,
      source_id: comparable.sourceId,
      distance_miles: comparable.distanceMiles,
      similarity: comparable.similarity,
      source_price: comparable.sourcePrice,
      adjusted_price: comparable.adjustedPrice,
      gross_adjustment: comparable.grossAdjustment,
      net_adjustment: comparable.netAdjustment,
      adjustments: comparable.adjustments,
      rank_order: index + 1,
    };
  });
}

export class PostgresValuationRepository {
  public constructor(private readonly pool: Pick<Pool, 'query'>) {}

  public async findSaleCandidates(
    propertyId: string,
    asOfDate: string,
    radiusMiles = 5,
    maxAgeDays = 730,
    limit = 50,
  ): Promise<ComparableCandidate[]> {
    const result = await this.pool.query<SaleCandidateRow>(
      'SELECT * FROM find_sale_comparable_candidates($1, $2, $3, $4, $5);',
      [propertyId, asOfDate, radiusMiles, maxAgeDays, limit],
    );
    return result.rows.map((row) => ({
      propertyId: row.property_id,
      sourceId: row.source_id,
      eventDate: dateOnly(row.event_date),
      price: finiteNumber(row.price, 'sale price'),
      distanceMiles: finiteNumber(row.distance_miles, 'sale distance'),
      propertyType: row.property_type,
      livingAreaSqft: row.living_area_sqft,
      bedrooms: nullableNumber(row.bedrooms, 'sale bedrooms'),
      bathrooms: nullableNumber(row.bathrooms, 'sale bathrooms'),
      yearBuilt: row.year_built,
    }));
  }

  public async findRentalCandidates(
    propertyId: string,
    asOfDate: string,
    radiusMiles = 5,
    maxAgeDays = 365,
    limit = 50,
  ): Promise<RentalComparable[]> {
    const result = await this.pool.query<RentalCandidateRow>(
      'SELECT * FROM find_rental_comparable_candidates($1, $2, $3, $4, $5);',
      [propertyId, asOfDate, radiusMiles, maxAgeDays, limit],
    );
    return result.rows.map((row) => ({
      propertyId: row.property_id,
      sourceId: row.source_id,
      observedAt: dateOnly(row.observed_at),
      monthlyRent: finiteNumber(row.monthly_rent, 'monthly rent'),
      distanceMiles: finiteNumber(row.distance_miles, 'rental distance'),
      propertyType: row.property_type,
      livingAreaSqft: row.living_area_sqft,
      bedrooms: nullableNumber(row.bedrooms, 'rental bedrooms'),
      bathrooms: nullableNumber(row.bathrooms, 'rental bathrooms'),
    }));
  }

  public async persistArv(
    propertyId: string,
    modelVersionId: string | null,
    engineVersion: string,
    valuationDate: string,
    result: EstimateResult,
    parameters: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<string> {
    const query = await this.pool.query<{ valuation_id: string }>(
      `SELECT persist_arv_estimate(
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
       ) AS valuation_id;`,
      [
        propertyId,
        modelVersionId,
        engineVersion,
        result.estimate,
        result.low,
        result.high,
        result.confidence,
        valuationDate,
        result.explanation,
        parameters,
        JSON.stringify(comparableEvidence(result)),
        idempotencyKey,
      ],
    );
    const id = query.rows[0]?.valuation_id;
    if (!id) throw new Error('ARV persistence returned no identifier');
    return id;
  }

  public async persistRent(
    propertyId: string,
    modelVersionId: string | null,
    engineVersion: string,
    estimateDate: string,
    result: EstimateResult,
    assumptions: Record<string, unknown>,
    parameters: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<string> {
    const query = await this.pool.query<{ rent_estimate_id: string }>(
      `SELECT persist_rent_estimate(
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
       ) AS rent_estimate_id;`,
      [
        propertyId,
        modelVersionId,
        engineVersion,
        result.estimate,
        result.low,
        result.high,
        result.confidence,
        estimateDate,
        assumptions,
        parameters,
        JSON.stringify(comparableEvidence(result)),
        idempotencyKey,
      ],
    );
    const id = query.rows[0]?.rent_estimate_id;
    if (!id) throw new Error('Rent persistence returned no identifier');
    return id;
  }

  public async persistRecommendation(
    propertyId: string,
    valuationId: string,
    rentEstimateId: string | null,
    strategy: 'flip' | 'rental',
    recommendation: OfferRecommendation,
    expectedReturn: number | null,
    assumptions: Record<string, unknown>,
    engineVersion: string,
    idempotencyKey: string,
  ): Promise<string> {
    const query = await this.pool.query<{ investment_recommendation_id: string }>(
      `SELECT persist_investment_recommendation(
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15
       ) AS investment_recommendation_id;`,
      [
        propertyId,
        valuationId,
        rentEstimateId,
        strategy,
        recommendation.decision,
        recommendation.maximumAllowableOffer,
        recommendation.recommendedOffer,
        recommendation.confidence,
        recommendation.riskBuffer,
        expectedReturn,
        recommendation.scenarios,
        assumptions,
        recommendation.explanation,
        engineVersion,
        idempotencyKey,
      ],
    );
    const id = query.rows[0]?.investment_recommendation_id;
    if (!id) throw new Error('Recommendation persistence returned no identifier');
    return id;
  }
}
