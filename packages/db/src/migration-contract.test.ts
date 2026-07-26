import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationsDir = resolve(__dirname, '../migrations');

function migration(name: string): string {
  return readFileSync(resolve(migrationsDir, name), 'utf8');
}

describe('extension migration', () => {
  it('enables required PostgreSQL extensions', () => {
    const sql = migration('0001_enable_extensions.up.sql');

    for (const extension of [
      'postgis',
      'postgis_topology',
      'pg_trgm',
      'btree_gist',
      'pgcrypto',
      'uuid-ossp',
      'unaccent',
      'cube',
      'earthdistance',
    ]) {
      expect(sql).toContain(
        `CREATE EXTENSION IF NOT EXISTS ${extension === 'uuid-ossp' ? '"uuid-ossp"' : extension}`,
      );
    }
  });
});
