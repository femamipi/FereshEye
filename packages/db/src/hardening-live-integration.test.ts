import { afterAll, describe, expect, it } from 'vitest';
import { applyMigrations, createPgClient, type DatabaseClient } from './migrations.js';
import {
  ensureRawSourceRecordPartitions,
  refreshCurrentPropertySnapshot,
  setCurrentTenant,
} from './operations.js';
import { applySeeds } from './seeds.js';

const liveDatabaseUrl = process.env.DATABASE_URL;
const shouldRunLiveDb = process.env.RUN_DB_INTEGRATION === '1' && Boolean(liveDatabaseUrl);
const describeLiveDb = shouldRunLiveDb ? describe : describe.skip;
const demoTenantId = '20000000-0000-4000-8000-000000000001';
const otherTenantId = '20000000-0000-4000-8000-000000000099';

let client: DatabaseClient | undefined;

afterAll(async () => {
  await client?.end?.();
});

describeLiveDb('live operational hardening', () => {
  it('enforces snapshot, partition, tenant, and audit controls on PostGIS', async () => {
    client = await createPgClient(liveDatabaseUrl as string);
    await applyMigrations(client);
    await applySeeds(client);
    const extensionResult = (await client.query(
      `SELECT extname FROM pg_extension
       WHERE extname IN ('postgis', 'postgis_topology', 'pg_trgm', 'btree_gist', 'pgcrypto', 'uuid-ossp', 'unaccent', 'cube', 'earthdistance')
       ORDER BY extname;`,
    )) as { rows?: Array<{ extname: string }> };
    expect(extensionResult.rows).toHaveLength(9);

    const refreshResult = await refreshCurrentPropertySnapshot(client);
    expect(refreshResult.refreshedRowCount).toBeGreaterThan(0);

    await client.query('SET ROLE eagleeye_runtime');
    await client.query('BEGIN;');
    await setCurrentTenant(client, demoTenantId);
    const tenantLeadResult = (await client.query('SELECT lead_id FROM leads;')) as {
      rows?: Array<{ lead_id: string }>;
    };
    expect(tenantLeadResult.rows).toHaveLength(1);
    await client.query('COMMIT;');

    await client.query('BEGIN;');
    await setCurrentTenant(client, otherTenantId);
    const crossTenantLeadResult = (await client.query('SELECT lead_id FROM leads;')) as {
      rows?: Array<{ lead_id: string }>;
    };
    expect(crossTenantLeadResult.rows).toHaveLength(0);
    await client.query('COMMIT;');

    await client.query('BEGIN;');
    await setCurrentTenant(client, demoTenantId);
    const auditResult = (await client.query(
      `INSERT INTO audit_logs (tenant_id, actor_type, action, resource_type)
       VALUES ($1, 'system', 'integration_test', 'database')
       RETURNING audit_log_id;`,
      [demoTenantId],
    )) as { rows?: Array<{ audit_log_id: string }> };
    await expect(
      client.query('UPDATE audit_logs SET action = $2 WHERE audit_log_id = $1;', [
        auditResult.rows?.[0]?.audit_log_id,
        'mutated',
      ]),
    ).rejects.toThrow('audit records are append-only');
    await client.query('ROLLBACK;');
    await client.query('RESET ROLE');

    const partitionResult = (await client.query(
      `SELECT c.relname
       FROM pg_inherits i
       JOIN pg_class c ON c.oid = i.inhrelid
       JOIN pg_class p ON p.oid = i.inhparent
       WHERE p.relname = 'raw_source_records' AND c.relname LIKE 'raw_source_records_%';`,
    )) as { rows?: Array<{ relname: string }> };
    expect(partitionResult.rows?.length).toBeGreaterThanOrEqual(4);

    await ensureRawSourceRecordPartitions(client, 6);
    const extendedPartitionResult = (await client.query(
      `SELECT count(*)::int AS count
       FROM pg_inherits i
       JOIN pg_class p ON p.oid = i.inhparent
       WHERE p.relname = 'raw_source_records';`,
    )) as { rows?: Array<{ count: number }> };
    expect(extendedPartitionResult.rows?.[0]?.count).toBeGreaterThanOrEqual(8);
  });
});
