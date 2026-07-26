import { describe, expect, it, vi } from 'vitest';
import { assertSafeRuntimeDatabaseRole } from './database-role.js';

function roleRow(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    role_name: 'eagleeye_api',
    is_superuser: false,
    bypasses_rls: false,
    inherits_roles: true,
    is_runtime_member: true,
    owns_protected_tables: false,
    ...overrides,
  };
}

describe('runtime database role guard', () => {
  it('accepts a non-owner login that inherits the restricted runtime role', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [roleRow()] });

    await expect(assertSafeRuntimeDatabaseRole({ query })).resolves.toEqual({
      roleName: 'eagleeye_api',
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('pg_has_role'), [
      expect.arrayContaining(['auth_identities', 'audit_logs']),
    ]);
  });

  it.each([
    ['superuser', { is_superuser: true }],
    ['RLS bypass', { bypasses_rls: true }],
    ['non-inheriting login', { inherits_roles: false }],
    ['missing runtime membership', { is_runtime_member: false }],
    ['protected-table owner', { owns_protected_tables: true }],
  ])('rejects a %s database role', async (_label, override) => {
    const query = vi.fn().mockResolvedValue({ rows: [roleRow(override)] });

    await expect(assertSafeRuntimeDatabaseRole({ query })).rejects.toThrow('Unsafe database role');
  });
});
