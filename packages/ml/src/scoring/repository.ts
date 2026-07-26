import type { Pool } from 'pg';
import type {
  CompetitionPrediction,
  MarketTrendPrediction,
  PropertyScoreResult,
} from './contracts.js';

export interface PersistScoreRequest {
  propertyId: string;
  modelVersionId: string | null;
  scoreProfileVersionId: string;
  score: PropertyScoreResult;
  competition: CompetitionPrediction;
  marketTrend: MarketTrendPrediction;
  evidenceAsOf: string;
  idempotencyKey: string;
}

export class PostgresScoringRepository {
  public constructor(private readonly pool: Pick<Pool, 'query'>) {}

  public async persistScore(request: PersistScoreRequest): Promise<string> {
    const result = await this.pool.query<{ property_score_id: string }>(
      `SELECT persist_property_intelligence_score(
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
       ) AS property_score_id;`,
      [
        request.propertyId,
        request.modelVersionId,
        request.scoreProfileVersionId,
        request.score.score,
        request.score.confidence,
        request.score.decision,
        request.score.categoryScores,
        JSON.stringify(request.score.contributions),
        request.score.explanation,
        request.competition,
        request.marketTrend,
        request.evidenceAsOf,
        request.idempotencyKey,
      ],
    );
    const id = result.rows[0]?.property_score_id;
    if (!id) throw new Error('Score persistence returned no identifier');
    return id;
  }
}
