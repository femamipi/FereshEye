import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg, { type Client as PgClient } from 'pg';

const { Client } = pg;

export type MigrationDirection = 'up' | 'down';

export interface MigrationFile {
  id: string;
  name: string;
  upPath: string;
  downPath: string;
  upSql: string;
  downSql: string;
  checksum: string;
}

export interface DatabaseClient {
  query: (sql: string, params?: readonly unknown[]) => Promise<unknown>;
  connect?: () => Promise<void>;
  end?: () => Promise<void>;
}

export interface AppliedMigrationRow {
  id: string;
  name: string;
  checksum: string;
  applied_at: Date;
}

const currentFile = fileURLToPath(import.meta.url);
const defaultMigrationsDir = resolve(currentFile, '../../migrations');

export function getDefaultMigrationsDir(): string {
  return defaultMigrationsDir;
}

function checksum(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

export function loadMigrations(migrationsDir = defaultMigrationsDir): MigrationFile[] {
  const files = readdirSync(migrationsDir);
  const upFiles = files.filter((file) => file.endsWith('.up.sql')).sort();

  return upFiles.map((upFile) => {
    const id = upFile.slice(0, 4);
    const downFile = upFile.replace('.up.sql', '.down.sql');
    if (!files.includes(downFile)) {
      throw new Error(`Missing down migration for ${upFile}`);
    }

    const upPath = resolve(migrationsDir, upFile);
    const downPath = resolve(migrationsDir, downFile);
    const upSql = readFileSync(upPath, 'utf8');

    return {
      id,
      name: basename(upFile, '.up.sql').slice(5),
      upPath,
      downPath,
      upSql,
      downSql: readFileSync(downPath, 'utf8'),
      checksum: checksum(upSql),
    };
  });
}

export async function ensureMigrationTable(client: DatabaseClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY,
      name text NOT NULL,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

export async function getAppliedMigrations(
  client: DatabaseClient,
): Promise<Map<string, AppliedMigrationRow>> {
  const result = (await client.query(
    'SELECT id, name, checksum, applied_at FROM schema_migrations ORDER BY id ASC;',
  )) as { rows?: AppliedMigrationRow[] };

  return new Map((result.rows ?? []).map((row) => [row.id, row]));
}

export async function applyMigrations(
  client: DatabaseClient,
  migrations = loadMigrations(),
): Promise<MigrationFile[]> {
  await ensureMigrationTable(client);
  await client.query('SELECT pg_advisory_lock(hashtext($1));', ['eagleeye-schema-migrations']);

  const applied: MigrationFile[] = [];
  try {
    const appliedRows = await getAppliedMigrations(client);

    for (const migration of migrations) {
      const existing = appliedRows.get(migration.id);
      if (existing) {
        if (existing.checksum !== migration.checksum) {
          throw new Error(`Checksum mismatch for migration ${migration.id}`);
        }
        continue;
      }

      await client.query('BEGIN;');
      try {
        await client.query(migration.upSql);
        await client.query(
          'INSERT INTO schema_migrations (id, name, checksum) VALUES ($1, $2, $3);',
          [migration.id, migration.name, migration.checksum],
        );
        await client.query('COMMIT;');
        applied.push(migration);
      } catch (error) {
        await client.query('ROLLBACK;');
        throw error;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1));', ['eagleeye-schema-migrations']);
  }

  return applied;
}

export async function rollbackLastMigration(
  client: DatabaseClient,
  migrations = loadMigrations(),
): Promise<MigrationFile | null> {
  await ensureMigrationTable(client);
  const result = (await client.query(
    'SELECT id FROM schema_migrations ORDER BY id DESC LIMIT 1;',
  )) as { rows?: Array<{ id: string }> };
  const latest = result.rows?.[0];

  if (!latest) {
    return null;
  }

  const migration = migrations.find((candidate) => candidate.id === latest.id);
  if (!migration) {
    throw new Error(`No local migration file found for applied migration ${latest.id}`);
  }

  await client.query('SELECT pg_advisory_lock(hashtext($1));', ['eagleeye-schema-migrations']);
  try {
    await client.query('BEGIN;');
    try {
      await client.query(migration.downSql);
      await client.query('DELETE FROM schema_migrations WHERE id = $1;', [migration.id]);
      await client.query('COMMIT;');
    } catch (error) {
      await client.query('ROLLBACK;');
      throw error;
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1));', ['eagleeye-schema-migrations']);
  }

  return migration;
}

export async function createPgClient(connectionString: string): Promise<PgClient> {
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}
