import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisSearchCacheStore } from './cache.js';
import { SearchCursorCodec } from './cursor.js';
import { PostgresSearchProjectionRepository, SearchIndexerRunner } from './indexer.js';
import { FetchOpenSearchTransport, OpenSearchPropertyGateway } from './opensearch.js';

const { Pool } = pg;
const runLive =
  process.env.RUN_SEARCH_INTEGRATION === '1' &&
  Boolean(process.env.DATABASE_URL) &&
  Boolean(process.env.OPENSEARCH_URL);
const runRedis = runLive && Boolean(process.env.REDIS_URL);

describe.skipIf(!runLive)('search live integration', () => {
  const suffix = randomUUID().replaceAll('-', '');
  const login = `eagleeye_search_test_${suffix}`;
  const password = `search-${suffix}`;
  const alias = `eagleeye-properties-test-${suffix}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const restricted = new Pool({
    connectionString: `postgres://${login}:${password}@localhost:5432/eagleeye`,
    max: 2,
  });
  const transport = new FetchOpenSearchTransport(
    process.env.OPENSEARCH_URL ?? 'http://127.0.0.1:9200',
  );
  const gateway = new OpenSearchPropertyGateway(
    transport,
    new SearchCursorCodec(`search-live-${suffix}-cursor-secret-material`),
    alias,
  );

  beforeAll(async () => {
    await admin.query(
      `CREATE ROLE ${login}
       LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
       PASSWORD '${password}';`,
    );
    await admin.query(`GRANT eagleeye_search_indexer TO ${login};`);
    await gateway.ensureIndex();
  });

  afterAll(async () => {
    await restricted.end();
    const aliases = await transport
      .request<Record<string, unknown>>('GET', `/_alias/${alias}`)
      .catch(() => ({}));
    for (const indexName of Object.keys(aliases)) {
      await transport.request('DELETE', `/${indexName}`).catch(() => undefined);
    }
    await admin.query(`DROP ROLE IF EXISTS ${login};`);
    await admin.end();
  });

  it('projects, searches, and removes a property through fenced outbox work', async () => {
    const propertyId = randomUUID();
    const state = await admin.query<{ state_id: string }>(
      `SELECT state_id FROM states WHERE state_code = 'LA' LIMIT 1;`,
    );
    const county = await admin.query<{ county_id: string }>(
      `SELECT county_id FROM counties WHERE state_id = $1 LIMIT 1;`,
      [state.rows[0]!.state_id],
    );
    await admin.query(
      `INSERT INTO properties (
         property_id, state_id, county_id, normalized_address, city, state_code, postal_code,
         latitude, longitude, geom, geog, property_type, current_lifecycle_stage,
         data_confidence_score, record_status
       ) VALUES (
         $1, $2, $3, $4, 'New Orleans', 'LA', '70112',
         29.95, -90.07, ST_SetSRID(ST_MakePoint(-90.07, 29.95), 4326),
         ST_SetSRID(ST_MakePoint(-90.07, 29.95), 4326)::geography,
         'single_family', 'lead', 0.93, 'active'
       );`,
      [
        propertyId,
        state.rows[0]!.state_id,
        county.rows[0]!.county_id,
        `999 Search Integration Way ${suffix}`,
      ],
    );

    const repository = new PostgresSearchProjectionRepository(restricted);
    const epoch = { advance: async () => undefined };
    const runner = new SearchIndexerRunner(
      repository,
      gateway,
      epoch,
      `indexer-${suffix}`,
      100,
      60,
    );
    const indexed = await runner.runOnce();
    expect(indexed.indexed).toBeGreaterThan(0);
    await transport.request('POST', `/${alias}/_refresh`);

    const found = await gateway.search({
      query: suffix,
      stateCode: 'LA',
      sort: 'relevance',
      limit: 10,
    });
    expect(found.items.some((item) => item.property.propertyId === propertyId)).toBe(true);

    const tenant = await admin.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM tenants ORDER BY created_at LIMIT 1;`,
    );
    await admin.query('BEGIN;');
    try {
      await admin.query(`SELECT set_config('app.tenant_id', $1, true);`, [
        tenant.rows[0]!.tenant_id,
      ]);
      await admin.query(
        `INSERT INTO property_scores (property_id, tenant_id, unified_score)
         VALUES ($1, $2, 99);`,
        [propertyId, tenant.rows[0]!.tenant_id],
      );
      await admin.query('COMMIT;');
    } catch (error) {
      await admin.query('ROLLBACK;');
      throw error;
    }
    const tenantScoreOutbox = await admin.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM property_search_outbox
       WHERE property_id = $1;`,
      [propertyId],
    );
    expect(Number(tenantScoreOutbox.rows[0]!.count)).toBe(0);

    await admin.query(
      `UPDATE properties SET record_status = 'archived', archived_at = now() WHERE property_id = $1;`,
      [propertyId],
    );
    let deleted = 0;
    for (let attempt = 0; attempt < 5 && deleted === 0; attempt += 1) {
      deleted += (await runner.runOnce()).deleted;
    }
    expect(deleted).toBeGreaterThan(0);
    await transport.request('POST', `/${alias}/_refresh`);
    const absent = await gateway.search({
      query: suffix,
      stateCode: 'LA',
      sort: 'relevance',
      limit: 10,
    });
    expect(absent.items.some((item) => item.property.propertyId === propertyId)).toBe(false);

    await admin.query('DELETE FROM properties WHERE property_id = $1;', [propertyId]);
    const physicalDeleteOutbox = await admin.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM property_search_outbox
       WHERE property_id = $1
         AND status = 'pending';`,
      [propertyId],
    );
    expect(Number(physicalDeleteOutbox.rows[0]!.count)).toBe(1);
    expect((await runner.runOnce()).deleted).toBeGreaterThan(0);
    const completedDelete = await admin.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM property_search_outbox
       WHERE property_id = $1;`,
      [propertyId],
    );
    expect(Number(completedDelete.rows[0]!.count)).toBe(0);
  }, 30_000);

  it.skipIf(!runRedis)('stores bounded values and advances epochs in live Redis', async () => {
    const cache = new RedisSearchCacheStore(process.env.REDIS_URL!, false);
    const valueKey = `eagleeye:test:value:${suffix}`;
    const epochKey = `eagleeye:test:epoch:${suffix}`;
    try {
      await cache.set(valueKey, '{"ok":true}', 5);
      await expect(cache.get(valueKey)).resolves.toBe('{"ok":true}');
      await expect(cache.increment(epochKey)).resolves.toBe(1);
      await expect(cache.increment(epochKey)).resolves.toBe(2);
    } finally {
      await cache.close();
    }
  });
});
