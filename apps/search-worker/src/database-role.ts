import type { Pool } from 'pg';

interface RoleRow {
  role_name: string;
  is_superuser: boolean;
  bypasses_rls: boolean;
  inherits_roles: boolean;
  owns_protected_table: boolean;
  is_indexer_member: boolean;
}

export async function assertSafeSearchDatabaseRole(pool: Pick<Pool, 'query'>): Promise<string> {
  const result = await pool.query<RoleRow>(
    `SELECT
       current_user AS role_name,
       role.rolsuper AS is_superuser,
       role.rolbypassrls AS bypasses_rls,
       role.rolinherit AS inherits_roles,
       EXISTS (
         SELECT 1 FROM pg_class relation
         WHERE relation.relowner = role.oid
           AND relation.relname IN ('properties', 'property_search_outbox')
       ) AS owns_protected_table,
       pg_has_role(current_user, 'eagleeye_search_indexer', 'member') AS is_indexer_member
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
    !role.is_indexer_member
  ) {
    throw new Error(
      'Unsafe database role: search indexing requires a non-owner, non-superuser, RLS-enforced login that inherits eagleeye_search_indexer',
    );
  }
  return role.role_name;
}
