import type { Pool } from 'pg';

export async function assertAgentDatabaseRole(database: Pick<Pool, 'query'>): Promise<void> {
  const result = await database.query<{ allowed: boolean }>(
    `SELECT pg_has_role(current_user, 'eagleeye_agent', 'member') AS allowed;`,
  );
  if (!result.rows[0]?.allowed) {
    throw new Error('Worker database role must inherit the eagleeye_agent capability');
  }
}
