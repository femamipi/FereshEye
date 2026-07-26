import { describe, expect, it, vi } from 'vitest';
import { assertSafeSearchDatabaseRole } from './database-role.js';

describe('search database role guard', () => {
  it('accepts only a restricted indexer member', async () => {
    const pool = {
      query: vi.fn().mockResolvedValue({
        rows: [
          {
            role_name: 'search_login',
            is_superuser: false,
            bypasses_rls: false,
            inherits_roles: true,
            owns_protected_table: false,
            is_indexer_member: true,
          },
        ],
      }),
    };
    await expect(assertSafeSearchDatabaseRole(pool as never)).resolves.toBe('search_login');
  });

  it.each([
    ['superuser', { is_superuser: true }],
    ['RLS bypass', { bypasses_rls: true }],
    ['owner', { owns_protected_table: true }],
    ['missing membership', { is_indexer_member: false }],
  ])('rejects %s privileges', async (_name, unsafe) => {
    const pool = {
      query: vi.fn().mockResolvedValue({
        rows: [
          {
            role_name: 'unsafe',
            is_superuser: false,
            bypasses_rls: false,
            inherits_roles: true,
            owns_protected_table: false,
            is_indexer_member: true,
            ...unsafe,
          },
        ],
      }),
    };
    await expect(assertSafeSearchDatabaseRole(pool as never)).rejects.toThrow(
      'Unsafe database role',
    );
  });
});
