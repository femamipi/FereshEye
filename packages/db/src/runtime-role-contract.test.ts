import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sql = readFileSync(
  resolve(__dirname, '../migrations/0016_runtime_role_security.up.sql'),
  'utf8',
);

describe('runtime role contract', () => {
  it('provisions a non-login, non-superuser, no-bypass-RLS runtime role', () => {
    expect(sql).toContain('CREATE ROLE eagleeye_runtime NOLOGIN NOSUPERUSER');
    expect(sql).toContain('NOINHERIT NOBYPASSRLS');
  });

  it('grants the runtime role only tenant-owned operational tables', () => {
    expect(sql).toContain('GRANT USAGE ON SCHEMA public TO eagleeye_runtime');
    expect(sql).toContain('leads');
    expect(sql).toContain('audit_logs');
    expect(sql).toContain('data_access_logs');
  });
});
