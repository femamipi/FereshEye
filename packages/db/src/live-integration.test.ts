import { afterAll, describe, expect, it } from 'vitest';
import { applyMigrations, createPgClient, type DatabaseClient } from './migrations.js';
import { applySeeds } from './seeds.js';

const liveDatabaseUrl = process.env.DATABASE_URL;
const shouldRunLiveDb = process.env.RUN_DB_INTEGRATION === '1' && Boolean(liveDatabaseUrl);
const describeLiveDb = shouldRunLiveDb ? describe : describe.skip;

let client: DatabaseClient | undefined;

afterAll(async () => {
  await client?.end?.();
});

describeLiveDb('live database integration', () => {
  it('applies migrations, seed fixtures, and verifies critical database capabilities', async () => {
    client = await createPgClient(liveDatabaseUrl as string);

    await applyMigrations(client);
    await applySeeds(client);

    const extensionResult = (await client.query(
      "SELECT extname FROM pg_extension WHERE extname IN ('postgis', 'pg_trgm', 'pgcrypto') ORDER BY extname;",
    )) as { rows?: Array<{ extname: string }> };
    expect(extensionResult.rows?.map((row) => row.extname)).toEqual([
      'pg_trgm',
      'pgcrypto',
      'postgis',
    ]);

    const propertyResult = (await client.query(
      "SELECT property_id, normalized_address FROM properties WHERE normalized_address = '123 SAMPLE ST NEW ORLEANS LA 70116';",
    )) as { rows?: Array<{ property_id: string; normalized_address: string }> };
    expect(propertyResult.rows).toHaveLength(1);

    await client.query('REFRESH MATERIALIZED VIEW current_property_snapshot;');
    const refreshedScoreResult = (await client.query(
      'SELECT latest_unified_score FROM current_property_snapshot WHERE property_id = $1;',
      [propertyResult.rows?.[0]?.property_id],
    )) as { rows?: Array<{ unified_score: string | null }> };
    expect(refreshedScoreResult.rows?.[0]?.latest_unified_score).toBe('84.250');
  });
});
