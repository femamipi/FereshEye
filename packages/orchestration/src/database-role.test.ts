import { describe, expect, it, vi } from 'vitest';
import { assertSafeOrchestrationOperatorDatabaseRole } from './database-role.js';

function roleRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    role_name: 'eagleeye_replay_operator',
    is_superuser: false,
    bypasses_rls: false,
    inherits_roles: true,
    can_create_database: false,
    can_create_role: false,
    is_operator_member: true,
    is_ingestion_member: false,
    inherits_protected_owner: false,
    has_destructive_privileges: false,
    ...overrides,
  };
}

describe('orchestration operator database role guard', () => {
  it('accepts a dedicated operator login', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [roleRow()] });

    await expect(assertSafeOrchestrationOperatorDatabaseRole({ query } as never)).resolves.toEqual({
      roleName: 'eagleeye_replay_operator',
    });
  });

  it.each([
    ['superuser', { is_superuser: true }],
    ['RLS bypass', { bypasses_rls: true }],
    ['database creator', { can_create_database: true }],
    ['role creator', { can_create_role: true }],
    ['missing operator membership', { is_operator_member: false }],
    ['ingestion membership', { is_ingestion_member: true }],
    ['protected owner membership', { inherits_protected_owner: true }],
    ['destructive table privilege', { has_destructive_privileges: true }],
  ])('rejects a %s', async (_label, overrides) => {
    const query = vi.fn().mockResolvedValue({ rows: [roleRow(overrides)] });

    await expect(assertSafeOrchestrationOperatorDatabaseRole({ query } as never)).rejects.toThrow(
      'Unsafe database role',
    );
  });
});
