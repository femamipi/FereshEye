import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseClient } from './migrations.js';

export interface SeedFile {
  id: string;
  name: string;
  path: string;
  sql: string;
  checksum: string;
}

export interface AppliedSeedRow {
  id: string;
  name: string;
  checksum: string;
  applied_at: Date;
}

const currentFile = fileURLToPath(import.meta.url);
const defaultSeedsDir = resolve(currentFile, '../../seeds');

export function getDefaultSeedsDir(): string {
  return defaultSeedsDir;
}

function checksum(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

export function loadSeeds(seedsDir = defaultSeedsDir): SeedFile[] {
  return readdirSync(seedsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => {
      const path = resolve(seedsDir, file);
      const sql = readFileSync(path, 'utf8');

      return {
        id: file.slice(0, 4),
        name: basename(file, '.sql').slice(5),
        path,
        sql,
        checksum: checksum(sql),
      };
    });
}

export async function ensureSeedTable(client: DatabaseClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS seed_history (
      id text PRIMARY KEY,
      name text NOT NULL,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

export async function getAppliedSeeds(
  client: DatabaseClient,
): Promise<Map<string, AppliedSeedRow>> {
  const result = (await client.query(
    'SELECT id, name, checksum, applied_at FROM seed_history ORDER BY id ASC;',
  )) as { rows?: AppliedSeedRow[] };

  return new Map((result.rows ?? []).map((row) => [row.id, row]));
}

export async function applySeeds(client: DatabaseClient, seeds = loadSeeds()): Promise<SeedFile[]> {
  await ensureSeedTable(client);
  await client.query('SELECT pg_advisory_lock(hashtext($1));', ['eagleeye-seed-fixtures']);

  const applied: SeedFile[] = [];
  try {
    const appliedRows = await getAppliedSeeds(client);

    for (const seed of seeds) {
      const existing = appliedRows.get(seed.id);
      if (existing) {
        if (existing.checksum !== seed.checksum) {
          throw new Error(`Checksum mismatch for seed ${seed.id}`);
        }
        continue;
      }

      await client.query('BEGIN;');
      try {
        await client.query(seed.sql);
        await client.query('INSERT INTO seed_history (id, name, checksum) VALUES ($1, $2, $3);', [
          seed.id,
          seed.name,
          seed.checksum,
        ]);
        await client.query('COMMIT;');
        applied.push(seed);
      } catch (error) {
        await client.query('ROLLBACK;');
        throw error;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1));', ['eagleeye-seed-fixtures']);
  }

  return applied;
}
