import type { Queryable } from './identity-repository.js';

interface RuntimeRoleRow extends Record<string, unknown> {
  role_name: string;
  is_superuser: boolean;
  bypasses_rls: boolean;
  inherits_roles: boolean;
  is_runtime_member: boolean;
  owns_protected_tables: boolean;
}

export interface RuntimeDatabaseRole {
  roleName: string;
}

const protectedTables = [
  'users',
  'roles',
  'user_roles',
  'auth_identities',
  'service_accounts',
  'audit_logs',
  'leads',
  'deals',
] as const;

export async function assertSafeRuntimeDatabaseRole(
  database: Queryable,
): Promise<RuntimeDatabaseRole> {
  const result = await database.query(
    `SELECT
       current_user AS role_name,
       role.rolsuper AS is_superuser,
       role.rolbypassrls AS bypasses_rls,
       role.rolinherit AS inherits_roles,
       pg_has_role(current_user, 'eagleeye_runtime', 'member') AS is_runtime_member,
       EXISTS (
         SELECT 1
         FROM pg_class relation
         JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
         WHERE namespace.nspname = 'public'
           AND relation.relname = ANY($1::text[])
           AND relation.relowner = role.oid
       ) AS owns_protected_tables
     FROM pg_roles role
     WHERE role.rolname = current_user;`,
    [[...protectedTables]],
  );
  const row = result.rows[0] as RuntimeRoleRow | undefined;

  if (
    !row ||
    row.is_superuser ||
    row.bypasses_rls ||
    !row.inherits_roles ||
    !row.is_runtime_member ||
    row.owns_protected_tables
  ) {
    throw new Error(
      'Unsafe database role: authentication requires a non-owner, non-superuser, RLS-enforced login that inherits eagleeye_runtime',
    );
  }

  return { roleName: row.role_name };
}
