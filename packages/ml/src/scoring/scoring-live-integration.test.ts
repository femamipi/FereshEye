import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROFESSIONAL_FACTOR_CATALOG } from './catalog.js';
import type { PropertyScoreResult } from './contracts.js';
import { PostgresScoringRepository } from './repository.js';

const { Pool } = pg;
const runLive = process.env.RUN_ML_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

describe.skipIf(!runLive)('professional scoring live integration', () => {
  const suffix = randomUUID().replaceAll('-', '');
  const login = `eagleeye_scoring_test_${suffix}`;
  const password = `scoring-${suffix}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const restricted = new Pool({
    connectionString: `postgres://${login}:${password}@localhost:5432/eagleeye`,
    max: 2,
  });
  let tenantId: string;
  let userId: string;
  let propertyId: string;
  let profileId: string;
  let profileVersionId: string;

  beforeAll(async () => {
    await admin.query(
      `CREATE ROLE ${login}
       LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
       PASSWORD '${password}';`,
    );
    await admin.query(`GRANT eagleeye_scoring_engine, eagleeye_scoring_operator TO ${login};`);
    const tenant = await admin.query<{ tenant_id: string }>(
      `INSERT INTO tenants (tenant_name, account_status)
       VALUES ($1, 'active') RETURNING tenant_id;`,
      [`Scoring integration ${suffix}`],
    );
    tenantId = tenant.rows[0]!.tenant_id;
    const user = await admin.query<{ user_id: string }>(
      `INSERT INTO users (tenant_id, email, full_name, status)
       VALUES ($1, $2, 'Scoring Operator', 'active') RETURNING user_id;`,
      [tenantId, `scoring-${suffix}@example.test`],
    );
    userId = user.rows[0]!.user_id;
    propertyId = (
      await admin.query<{ property_id: string }>(
        `SELECT property_id FROM properties WHERE record_status = 'active' LIMIT 1;`,
      )
    ).rows[0]!.property_id;
    profileId = (
      await admin.query<{ score_profile_id: string }>(
        `INSERT INTO score_profiles (
           tenant_id, profile_name, investment_strategy, weights, created_by_user_id
         )
         VALUES ($1, $2, 'balanced', '{}'::jsonb, $3)
         RETURNING score_profile_id;`,
        [tenantId, `Scoring profile ${suffix}`, userId],
      )
    ).rows[0]!.score_profile_id;
  });

  afterAll(async () => {
    await restricted.end();
    if (tenantId) {
      await admin.query('DELETE FROM property_scores WHERE tenant_id = $1;', [tenantId]);
      await admin.query('DELETE FROM competition_predictions WHERE tenant_id = $1;', [tenantId]);
      await admin.query('DELETE FROM market_trend_predictions WHERE tenant_id = $1;', [tenantId]);
    }
    if (profileId) {
      await admin.query('DELETE FROM score_profiles WHERE score_profile_id = $1;', [profileId]);
    }
    if (userId) await admin.query('DELETE FROM users WHERE user_id = $1;', [userId]);
    if (tenantId) await admin.query('DELETE FROM tenants WHERE tenant_id = $1;', [tenantId]);
    await admin.query(`REVOKE eagleeye_scoring_engine, eagleeye_scoring_operator FROM ${login};`);
    await admin.query(`DROP ROLE IF EXISTS ${login};`);
    await admin.end();
  });

  it('activates a governed profile and atomically persists idempotent predictions and score', async () => {
    const client = await restricted.connect();
    try {
      await client.query('BEGIN;');
      await client.query(`SELECT set_config('app.tenant_id', $1, true);`, [tenantId]);
      profileVersionId = (
        await client.query<{ id: string }>(
          `SELECT register_score_profile_version($1, 1, $2, 70, 45, 0.55, $3) AS id;`,
          [profileId, JSON.stringify(PROFESSIONAL_FACTOR_CATALOG), userId],
        )
      ).rows[0]!.id;
      await client.query('SELECT activate_score_profile_version($1);', [profileVersionId]);

      const contributions = PROFESSIONAL_FACTOR_CATALOG.map((factor) => ({
        factorId: factor.id,
        category: factor.category,
        rawValue: null,
        normalizedValue: factor.missingValue,
        effectiveWeight: factor.weight,
        contribution: factor.weight * factor.missingValue,
        confidence: 0,
        freshness: 0,
        missing: true,
      }));
      const score: PropertyScoreResult = {
        score: 72,
        confidence: 0.7,
        decision: 'pursue',
        categoryScores: {
          location: 70,
          valuation: 80,
          condition: 65,
          distress: 75,
          ownership: 60,
          market: 70,
          rental: 68,
          returns: 82,
          competition: 65,
          hazard: 75,
          property: 70,
          data: 70,
        },
        contributions,
        topPositiveFactors: [],
        topNegativeFactors: [],
        missingFactors: [],
        staleFactors: [],
        explanation: { integration: true },
      };
      const repository = new PostgresScoringRepository(client);
      const request = {
        propertyId,
        modelVersionId: null,
        scoreProfileVersionId: profileVersionId,
        score,
        competition: {
          score: 35,
          confidence: 0.8,
          level: 'moderate' as const,
          components: { investorPressure: 0.4 },
        },
        marketTrend: {
          score: 65,
          confidence: 0.75,
          direction: 'rising' as const,
          annualPriceGrowth: 0.05,
          annualRentGrowth: 0.03,
          priceMomentum: 0.25,
          volatility: 0.02,
          liquidityTrend: 0.1,
        },
        evidenceAsOf: '2026-07-25T00:00:00.000Z',
        idempotencyKey: `score:${suffix}`,
      };
      const scoreId = await repository.persistScore(request);
      await expect(repository.persistScore(request)).resolves.toBe(scoreId);
      await client.query('SAVEPOINT conflicting_replay;');
      await expect(
        repository.persistScore({
          ...request,
          competition: { ...request.competition, score: 36 },
        }),
      ).rejects.toThrow('competition idempotency key was reused');
      await client.query('ROLLBACK TO SAVEPOINT conflicting_replay;');
      await client.query('COMMIT;');

      const persisted = await admin.query<{ factors: number; predictions: number }>(
        `SELECT jsonb_array_length(factor_snapshot)::integer AS factors,
           ((competition_prediction_id IS NOT NULL)::integer
            + (market_trend_prediction_id IS NOT NULL)::integer) AS predictions
         FROM property_scores WHERE property_score_id = $1;`,
        [scoreId],
      );
      expect(persisted.rows[0]).toEqual({
        factors: PROFESSIONAL_FACTOR_CATALOG.length,
        predictions: 2,
      });
    } catch (error) {
      await client.query('ROLLBACK;');
      throw error;
    } finally {
      client.release();
    }
  });
});
