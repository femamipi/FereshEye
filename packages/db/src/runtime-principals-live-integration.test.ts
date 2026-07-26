import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyMigrations, createPgClient, type DatabaseClient } from './migrations.js';
import { provisionRuntimePrincipals } from './runtime-principals.js';

const liveDatabaseUrl = process.env.DATABASE_URL;
const shouldRunLiveDb = process.env.RUN_DB_INTEGRATION === '1' && Boolean(liveDatabaseUrl);
const describeLiveDb = shouldRunLiveDb ? describe : describe.skip;
const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
const usernames = {
  api: `ee_api_${suffix}`,
  worker: `ee_worker_${suffix}`,
  search: `ee_search_${suffix}`,
};
const password = `Local-${randomUUID()}-Password`;
let administrator: DatabaseClient | undefined;

describeLiveDb('runtime principal live integration', () => {
  beforeAll(async () => {
    administrator = await createPgClient(liveDatabaseUrl as string);
    await applyMigrations(administrator);
  });

  afterAll(async () => {
    if (administrator) {
      for (const username of Object.values(usernames)) {
        await administrator.query(`DROP ROLE IF EXISTS "${username}";`);
      }
    }
    await administrator?.end?.();
  });

  it('idempotently provisions distinct least-privilege runtime logins', async () => {
    const environment = {
      migrationDatabaseUrl: liveDatabaseUrl as string,
      apiDatabaseUrl: withCredentials(liveDatabaseUrl as string, usernames.api, password),
      workerDatabaseUrl: withCredentials(liveDatabaseUrl as string, usernames.worker, password),
      searchDatabaseUrl: withCredentials(liveDatabaseUrl as string, usernames.search, password),
    };

    await provisionRuntimePrincipals(environment);
    await provisionRuntimePrincipals(environment);
    await expect(
      provisionRuntimePrincipals({
        ...environment,
        apiDatabaseUrl: withCredentials(
          liveDatabaseUrl as string,
          usernames.api,
          `${password}-wrong`,
        ),
      }),
    ).rejects.toThrow('credential');

    const stillValid = await createPgClient(environment.apiDatabaseUrl);
    await stillValid.end();

    const result = (await administrator?.query(
      `SELECT
         role.rolname,
         role.rolcanlogin,
         role.rolinherit,
         role.rolsuper,
         role.rolcreatedb,
         role.rolcreaterole,
         role.rolreplication,
         role.rolbypassrls,
         ARRAY(
           SELECT parent.rolname::text
           FROM pg_auth_members membership
           JOIN pg_roles parent ON parent.oid = membership.roleid
           WHERE membership.member = role.oid
             AND parent.rolname LIKE 'eagleeye_%'
           ORDER BY parent.rolname
         ) AS memberships
       FROM pg_roles role
       WHERE role.rolname = ANY($1::text[])
       ORDER BY role.rolname;`,
      [Object.values(usernames)],
    )) as {
      rows?: Array<{
        rolname: string;
        rolcanlogin: boolean;
        rolinherit: boolean;
        rolsuper: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
        rolreplication: boolean;
        rolbypassrls: boolean;
        memberships: string[];
      }>;
    };

    expect(result.rows).toEqual([
      expect.objectContaining({
        rolname: usernames.api,
        rolcanlogin: true,
        rolinherit: true,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
        memberships: ['eagleeye_runtime'],
      }),
      expect.objectContaining({
        rolname: usernames.search,
        memberships: ['eagleeye_search_indexer'],
      }),
      expect.objectContaining({
        rolname: usernames.worker,
        memberships: ['eagleeye_agent', 'eagleeye_ingestion'],
      }),
    ]);
  });
});

function withCredentials(connectionString: string, username: string, value: string): string {
  const url = new URL(connectionString);
  url.username = username;
  url.password = value;
  return url.toString();
}
