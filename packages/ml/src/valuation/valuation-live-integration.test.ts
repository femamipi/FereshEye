import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { estimateArv } from './arv.js';
import type { SubjectProperty } from './contracts.js';
import { PostgresValuationRepository } from './repository.js';

const { Pool } = pg;
const runLive = process.env.RUN_ML_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

describe.skipIf(!runLive)('valuation engine live integration', () => {
  const suffix = randomUUID().replaceAll('-', '');
  const login = `eagleeye_valuation_test_${suffix}`;
  const password = `valuation-${suffix}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const restricted = new Pool({
    connectionString: `postgres://${login}:${password}@localhost:5432/eagleeye`,
    max: 2,
  });
  const propertyIds: string[] = [];
  let tenantId: string;

  beforeAll(async () => {
    await admin.query(
      `CREATE ROLE ${login}
       LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
       PASSWORD '${password}';`,
    );
    await admin.query(`GRANT eagleeye_valuation_engine TO ${login};`);
    const tenant = await admin.query<{ tenant_id: string }>(
      `INSERT INTO tenants (tenant_name, account_status)
       VALUES ($1, 'active') RETURNING tenant_id;`,
      [`Valuation integration ${suffix}`],
    );
    tenantId = tenant.rows[0]!.tenant_id;

    const jurisdiction = await admin.query<{ state_id: string; county_id: string }>(
      `SELECT state.state_id, county.county_id
       FROM states state
       JOIN counties county ON county.state_id = state.state_id
       WHERE state.state_code = 'LA'
       LIMIT 1;`,
    );
    const { state_id: stateId, county_id: countyId } = jurisdiction.rows[0]!;
    for (let index = 0; index < 4; index += 1) {
      const property = await admin.query<{ property_id: string }>(
        `INSERT INTO properties (
           state_id, county_id, normalized_address, state_code, property_type,
           living_sqft, bedrooms, bathrooms, year_built, latitude, longitude,
           geom, geog
         )
         VALUES (
           $1, $2, $3, 'LA', 'single_family', $4, 3, 2, 1990,
           $5::numeric, $6::numeric,
           ST_SetSRID(ST_MakePoint($6::double precision, $5::double precision), 4326),
           ST_SetSRID(ST_MakePoint($6::double precision, $5::double precision), 4326)::geography
         )
         RETURNING property_id;`,
        [
          stateId,
          countyId,
          `valuation test ${suffix} ${index}`,
          1480 + index * 15,
          30 + index * 0.002,
          -90 + index * 0.002,
        ],
      );
      propertyIds.push(property.rows[0]!.property_id);
    }
    for (let index = 1; index < propertyIds.length; index += 1) {
      await admin.query(
        `INSERT INTO property_sales (
           property_id, state_id, county_id, property_type, building_sqft,
           bedrooms, bathrooms, sale_date, sale_price, arms_length_flag
         )
         VALUES ($1, $2, $3, 'single_family', $4, 3, 2, $5, $6, true);`,
        [
          propertyIds[index],
          stateId,
          countyId,
          1480 + index * 15,
          `2026-0${7 - index}-01`,
          235000 + index * 5000,
        ],
      );
    }
  });

  afterAll(async () => {
    await restricted.end();
    if (propertyIds.length > 0) {
      await admin.query('DELETE FROM properties WHERE property_id = ANY($1::uuid[]);', [
        propertyIds,
      ]);
    }
    if (tenantId) await admin.query('DELETE FROM tenants WHERE tenant_id = $1;', [tenantId]);
    await admin.query(`REVOKE eagleeye_valuation_engine FROM ${login};`);
    await admin.query(`DROP ROLE IF EXISTS ${login};`);
    await admin.end();
  });

  it('retrieves PostGIS candidates and atomically persists evidence and recommendation', async () => {
    const repository = new PostgresValuationRepository(restricted);
    const candidates = await repository.findSaleCandidates(
      propertyIds[0]!,
      '2026-07-01',
      5,
      730,
      20,
    );
    expect(candidates).toHaveLength(3);
    expect(candidates.every((candidate) => candidate.distanceMiles < 5)).toBe(true);

    const subject: SubjectProperty = {
      propertyId: propertyIds[0]!,
      asOfDate: '2026-07-01',
      propertyType: 'single_family',
      livingAreaSqft: 1480,
      bedrooms: 3,
      bathrooms: 2,
      yearBuilt: 1990,
    };
    const estimate = estimateArv(subject, candidates);
    const idempotencyKey = `arv:${suffix}`;
    const valuationId = await repository.persistArv(
      subject.propertyId,
      null,
      'valuation-1.0.0',
      subject.asOfDate,
      estimate,
      {},
      idempotencyKey,
    );
    await expect(
      repository.persistArv(
        subject.propertyId,
        null,
        'valuation-1.0.0',
        subject.asOfDate,
        estimate,
        {},
        idempotencyKey,
      ),
    ).resolves.toBe(valuationId);

    const client = await restricted.connect();
    try {
      await client.query('BEGIN;');
      await client.query(`SELECT set_config('app.tenant_id', $1, true);`, [tenantId]);
      const tenantRepository = new PostgresValuationRepository(client);
      const recommendationId = await tenantRepository.persistRecommendation(
        subject.propertyId,
        valuationId,
        null,
        'flip',
        {
          maximumAllowableOffer: 160000,
          recommendedOffer: 150000,
          confidence: estimate.confidence,
          riskBuffer: 10000,
          decision: 'pursue',
          scenarios: { downside: 140000, base: 150000, upside: 175000 },
          explanation: { method: 'integration' },
        },
        0.2,
        {},
        'valuation-1.0.0',
        `recommendation:${suffix}`,
      );
      expect(recommendationId).toMatch(/^[a-f0-9-]{36}$/);
      await client.query('COMMIT;');
    } finally {
      client.release();
    }

    const persisted = await admin.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM comparable_sales comparable
       JOIN comparable_sales_sets set ON set.comp_set_id = comparable.comp_set_id
       WHERE set.valuation_id = $1;`,
      [valuationId],
    );
    expect(persisted.rows[0]!.count).toBe('3');
  });
});
