import pg from 'pg';
import pino from 'pino';
import { PostgresSearchReindexRepository } from '@eagleeye/search';
import { z } from 'zod';

const { Pool } = pg;
const config = z
  .object({
    REINDEX_DATABASE_URL: z.string().url(),
    REINDEX_BATCH_SIZE: z.coerce.number().int().min(1).max(10_000).default(5000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .parse(process.env);
const logger = pino({
  level: config.LOG_LEVEL,
  base: { service: 'eagleeye-search-reindex' },
  redact: { paths: ['REINDEX_DATABASE_URL', '*.password'], censor: '[REDACTED]' },
});
const pool = new Pool({
  connectionString: config.REINDEX_DATABASE_URL,
  max: 2,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 30_000,
  application_name: 'eagleeye-search-reindex',
});

async function assertOperatorRole(): Promise<string> {
  const result = await pool.query<{
    role_name: string;
    is_superuser: boolean;
    bypasses_rls: boolean;
    inherits_roles: boolean;
    owns_protected_table: boolean;
    is_operator_member: boolean;
  }>(
    `SELECT current_user AS role_name,
       role.rolsuper AS is_superuser,
       role.rolbypassrls AS bypasses_rls,
       role.rolinherit AS inherits_roles,
       EXISTS (
         SELECT 1 FROM pg_class relation
         WHERE relation.relowner = role.oid
           AND relation.relname IN ('properties', 'property_search_outbox')
       ) AS owns_protected_table,
       pg_has_role(current_user, 'eagleeye_search_operator', 'member') AS is_operator_member
     FROM pg_roles role
     WHERE role.rolname = current_user;`,
  );
  const role = result.rows[0];
  if (
    !role ||
    role.is_superuser ||
    role.bypasses_rls ||
    !role.inherits_roles ||
    role.owns_protected_table ||
    !role.is_operator_member
  ) {
    throw new Error('Unsafe database role: reindex requires eagleeye_search_operator membership');
  }
  return role.role_name;
}

async function run(): Promise<void> {
  const roleName = await assertOperatorRole();
  const repository = new PostgresSearchReindexRepository(pool);
  let cursor: string | null = null;
  let total = 0;
  do {
    const batch = await repository.enqueue(cursor, config.REINDEX_BATCH_SIZE);
    total += batch.enqueuedCount;
    cursor = batch.nextCursor;
    logger.info(
      { roleName, batchCount: batch.enqueuedCount, total },
      'Search reindex batch enqueued',
    );
    if (batch.enqueuedCount < config.REINDEX_BATCH_SIZE) break;
  } while (cursor);
}

void run()
  .catch((error: unknown) => {
    logger.fatal({ err: error }, 'Search reindex enqueue failed');
    process.exitCode = 1;
  })
  .finally(() => pool.end());
