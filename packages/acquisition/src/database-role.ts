import type { Pool } from 'pg';

interface IngestionRoleRow {
  role_name: string;
  is_superuser: boolean;
  bypasses_rls: boolean;
  inherits_roles: boolean;
  can_create_database: boolean;
  can_create_role: boolean;
  is_ingestion_member: boolean;
  owns_protected_tables: boolean;
  inherits_protected_owner: boolean;
  has_destructive_privileges: boolean;
}

const protectedTables = [
  'data_sources',
  'source_acquisition_configs',
  'source_acquisition_checkpoints',
  'source_record_deduplication',
  'source_acquisition_rate_limits',
  'ingestion_jobs',
  'raw_source_records',
  'source_acquisition_schedules',
  'orchestration_jobs',
  'orchestration_job_attempts',
  'orchestration_outbox',
  'orchestration_job_replays',
] as const;

export async function assertSafeIngestionDatabaseRole(
  database: Pick<Pool, 'query'>,
): Promise<{ roleName: string }> {
  const result = await database.query<IngestionRoleRow>(
    `SELECT current_user AS role_name,
            role.rolsuper AS is_superuser,
            role.rolbypassrls AS bypasses_rls,
            role.rolinherit AS inherits_roles,
            role.rolcreatedb AS can_create_database,
            role.rolcreaterole AS can_create_role,
            pg_has_role(current_user, 'eagleeye_ingestion', 'member') AS is_ingestion_member,
            EXISTS (
              SELECT 1
              FROM pg_class relation
              JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
              WHERE namespace.nspname = 'public'
                AND relation.relname = ANY($1::text[])
                AND relation.relowner = role.oid
            ) AS owns_protected_tables,
            EXISTS (
              SELECT 1
              FROM pg_class relation
              JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
              WHERE namespace.nspname = 'public'
                AND relation.relname = ANY($1::text[])
                AND pg_has_role(current_user, relation.relowner, 'member')
            ) AS inherits_protected_owner,
            EXISTS (
              SELECT 1
              FROM pg_class relation
              JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
              WHERE namespace.nspname = 'public'
                AND relation.relname = ANY($1::text[])
                AND has_table_privilege(
                  current_user,
                  format('%I.%I', namespace.nspname, relation.relname),
                  'DELETE,TRUNCATE,TRIGGER'
                )
            ) AS has_destructive_privileges
     FROM pg_roles role
     WHERE role.rolname = current_user;`,
    [[...protectedTables]],
  );
  const row = result.rows[0];
  if (
    !row ||
    row.is_superuser ||
    row.bypasses_rls ||
    row.can_create_database ||
    row.can_create_role ||
    !row.inherits_roles ||
    !row.is_ingestion_member ||
    row.owns_protected_tables ||
    row.inherits_protected_owner ||
    row.has_destructive_privileges
  ) {
    throw new Error(
      'Unsafe database role: acquisition requires a least-privilege login that inherits only approved ingestion capabilities',
    );
  }
  return { roleName: row.role_name };
}
