import type { Client as PgClient } from 'pg';
import { createPgClient, type DatabaseClient } from './migrations.js';

const applicationRoles = [
  'eagleeye_runtime',
  'eagleeye_ingestion',
  'eagleeye_agent',
  'eagleeye_search_indexer',
] as const;

type ApplicationRole = (typeof applicationRoles)[number];
type PrincipalKind = 'api' | 'worker' | 'search';

interface PrincipalDefinition {
  kind: PrincipalKind;
  connectionString: string;
  requiredRoles: readonly ApplicationRole[];
}

interface ParsedPrincipal extends PrincipalDefinition {
  username: string;
  password: string;
  target: string;
}

interface PrincipalStateRow {
  role_name: string;
  can_login: boolean;
  inherits_roles: boolean;
  is_superuser: boolean;
  creates_database: boolean;
  creates_role: boolean;
  replicates: boolean;
  bypasses_rls: boolean;
  owns_database: boolean;
  has_privileged_membership: boolean;
  application_memberships: string[];
}

export interface RuntimePrincipalEnvironment {
  migrationDatabaseUrl: string;
  apiDatabaseUrl: string;
  workerDatabaseUrl: string;
  searchDatabaseUrl: string;
  requireTls?: boolean;
}

export interface RuntimePrincipalDependencies {
  createClient?: (connectionString: string) => Promise<PgClient>;
}

export async function provisionRuntimePrincipals(
  environment: RuntimePrincipalEnvironment,
  dependencies: RuntimePrincipalDependencies = {},
): Promise<void> {
  const createClient = dependencies.createClient ?? createPgClient;
  const migration = parseDatabaseUrl(
    'migration',
    environment.migrationDatabaseUrl,
    environment.requireTls ?? false,
  );
  const principals = [
    parsePrincipal(
      {
        kind: 'api',
        connectionString: environment.apiDatabaseUrl,
        requiredRoles: ['eagleeye_runtime'],
      },
      environment.requireTls ?? false,
    ),
    parsePrincipal(
      {
        kind: 'worker',
        connectionString: environment.workerDatabaseUrl,
        requiredRoles: ['eagleeye_ingestion', 'eagleeye_agent'],
      },
      environment.requireTls ?? false,
    ),
    parsePrincipal(
      {
        kind: 'search',
        connectionString: environment.searchDatabaseUrl,
        requiredRoles: ['eagleeye_search_indexer'],
      },
      environment.requireTls ?? false,
    ),
  ];

  validatePrincipalTargets(migration, principals);
  const administrator = await createClient(environment.migrationDatabaseUrl);
  try {
    await provisionWithAdministrator(administrator, principals, createClient);
  } finally {
    await administrator.end();
  }

  for (const principal of principals) {
    await verifyPrincipalConnection(principal, createClient);
  }
}

function parsePrincipal(definition: PrincipalDefinition, requireTls: boolean): ParsedPrincipal {
  const parsed = parseDatabaseUrl(definition.kind, definition.connectionString, requireTls);
  return { ...definition, ...parsed };
}

function parseDatabaseUrl(
  label: PrincipalKind | 'migration',
  connectionString: string,
  requireTls: boolean,
): { username: string; password: string; target: string } {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(`${label} database URL is invalid`);
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error(`${label} database URL must use PostgreSQL`);
  }
  if (
    requireTls &&
    !['require', 'verify-ca', 'verify-full'].includes(url.searchParams.get('sslmode') ?? '')
  ) {
    throw new Error(`${label} database URL must require TLS`);
  }

  const username = decodeUrlComponent(url.username, `${label} database username`);
  const password = decodeUrlComponent(url.password, `${label} database password`);
  const database = decodeUrlComponent(url.pathname.replace(/^\//, ''), `${label} database name`);
  if (!username || !password || !url.hostname || !database) {
    throw new Error(`${label} database URL must include host, database, username, and password`);
  }

  return {
    username,
    password,
    target: `${url.hostname.toLowerCase()}:${url.port || '5432'}/${database}`,
  };
}

function decodeUrlComponent(value: string, label: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new Error(`${label} is invalid`);
  }
}

function validatePrincipalTargets(
  migration: { username: string; target: string },
  principals: readonly ParsedPrincipal[],
): void {
  const usernames = new Set<string>();
  for (const principal of principals) {
    if (principal.target !== migration.target) {
      throw new Error(`${principal.kind} database URL targets a different database`);
    }
    if (
      principal.username === migration.username ||
      applicationRoles.includes(principal.username as ApplicationRole)
    ) {
      throw new Error(`${principal.kind} database login is not safely separated`);
    }
    if (usernames.has(principal.username)) {
      throw new Error('runtime database logins must be distinct');
    }
    usernames.add(principal.username);
  }
}

async function provisionWithAdministrator(
  administrator: DatabaseClient,
  principals: readonly ParsedPrincipal[],
  createClient: (connectionString: string) => Promise<PgClient>,
): Promise<void> {
  await administrator.query('BEGIN;');
  try {
    await administrator.query(
      "SELECT pg_advisory_xact_lock(hashtext('eagleeye-runtime-principal-provisioning'));",
    );
    await assertApplicationRolesExist(administrator);
    const existingPrincipals = await getExistingPrincipals(administrator, principals);
    for (const principal of principals) {
      if (existingPrincipals.has(principal.username)) {
        await verifyPrincipalCredential(principal, createClient);
      }
    }
    await administrator.query(ensureLoginFunctionSql);

    for (const principal of principals) {
      await administrator.query('SELECT pg_temp.ensure_runtime_login($1, $2, $3);', [
        principal.username,
        existingPrincipals.has(principal.username) ? null : principal.password,
        existingPrincipals.has(principal.username),
      ]);
      const unexpectedRoles = applicationRoles.filter(
        (role) => !principal.requiredRoles.includes(role),
      );
      if (unexpectedRoles.length > 0) {
        await administrator.query(
          `REVOKE ${unexpectedRoles.map(quoteIdentifier).join(', ')} FROM ${quoteIdentifier(principal.username)};`,
        );
      }
      await administrator.query(
        `GRANT ${principal.requiredRoles.map(quoteIdentifier).join(', ')} TO ${quoteIdentifier(principal.username)};`,
      );
      await verifyPrincipalState(administrator, principal);
    }
    await administrator.query('COMMIT;');
  } catch (error) {
    await administrator.query('ROLLBACK;');
    throw sanitizeProvisioningError(error);
  }
}

async function getExistingPrincipals(
  client: DatabaseClient,
  principals: readonly ParsedPrincipal[],
): Promise<Set<string>> {
  const result = (await client.query(
    'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname;',
    [principals.map((principal) => principal.username)],
  )) as { rows?: Array<{ rolname: string }> };
  return new Set((result.rows ?? []).map((row) => row.rolname));
}

async function assertApplicationRolesExist(client: DatabaseClient): Promise<void> {
  const result = (await client.query(
    'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname;',
    [[...applicationRoles]],
  )) as { rows?: Array<{ rolname: string }> };
  const found = new Set((result.rows ?? []).map((row) => row.rolname));
  const missing = applicationRoles.filter((role) => !found.has(role));
  if (missing.length > 0) {
    throw new Error(`required application roles are missing: ${missing.join(', ')}`);
  }
}

async function verifyPrincipalState(
  client: DatabaseClient,
  principal: Pick<ParsedPrincipal, 'kind' | 'username' | 'requiredRoles'>,
): Promise<void> {
  const result = (await client.query(principalStateSql, [
    principal.username,
    [...applicationRoles],
  ])) as { rows?: PrincipalStateRow[] };
  assertPrincipalState(principal.kind, principal.requiredRoles, result.rows?.[0]);
}

export function assertPrincipalState(
  kind: PrincipalKind,
  requiredRoles: readonly ApplicationRole[],
  state: PrincipalStateRow | undefined,
): void {
  const actualMemberships = [...(state?.application_memberships ?? [])].sort();
  const expectedMemberships = [...requiredRoles].sort();
  if (
    !state ||
    !state.can_login ||
    !state.inherits_roles ||
    state.is_superuser ||
    state.creates_database ||
    state.creates_role ||
    state.replicates ||
    state.bypasses_rls ||
    state.owns_database ||
    state.has_privileged_membership ||
    JSON.stringify(actualMemberships) !== JSON.stringify(expectedMemberships)
  ) {
    throw new Error(`${kind} database principal failed least-privilege verification`);
  }
}

async function verifyPrincipalConnection(
  principal: ParsedPrincipal,
  createClient: (connectionString: string) => Promise<PgClient>,
): Promise<void> {
  let client: PgClient | undefined;
  try {
    client = await createClient(principal.connectionString);
    await verifyPrincipalState(client, principal);
  } catch {
    throw new Error(`${principal.kind} database principal credential verification failed`);
  } finally {
    await client?.end();
  }
}

async function verifyPrincipalCredential(
  principal: ParsedPrincipal,
  createClient: (connectionString: string) => Promise<PgClient>,
): Promise<void> {
  let client: PgClient | undefined;
  try {
    client = await createClient(principal.connectionString);
    const result = await client.query<{ role_name: string }>(
      'SELECT current_user::text AS role_name;',
    );
    if (result.rows[0]?.role_name !== principal.username) {
      throw new Error('unexpected database identity');
    }
  } catch {
    throw new Error(
      `${principal.kind} database principal credential must authenticate before in-place update`,
    );
  } finally {
    await client?.end();
  }
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function sanitizeProvisioningError(error: unknown): Error {
  if (
    error instanceof Error &&
    error.message.startsWith('required application roles are missing')
  ) {
    return error;
  }
  if (error instanceof Error && error.message.includes('least-privilege verification')) {
    return error;
  }
  if (error instanceof Error && error.message.includes('credential must authenticate')) {
    return error;
  }
  return new Error('runtime database principal provisioning failed');
}

const ensureLoginFunctionSql = `
  CREATE OR REPLACE FUNCTION pg_temp.ensure_runtime_login(
    target_name text,
    target_password text,
    expected_existing boolean
  )
  RETURNS void
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
  BEGIN
    IF target_name IS NULL OR target_name = '' THEN
      RAISE EXCEPTION 'runtime login name is required';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_name) THEN
      IF NOT expected_existing THEN
        RAISE EXCEPTION 'runtime login appeared during provisioning';
      END IF;
      EXECUTE format(
        'ALTER ROLE %I WITH LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
        target_name
      );
    ELSE
      IF expected_existing THEN
        RAISE EXCEPTION 'runtime login disappeared during provisioning';
      END IF;
      IF target_password IS NULL OR target_password = '' THEN
        RAISE EXCEPTION 'new runtime login password is required';
      END IF;
      EXECUTE format(
        'CREATE ROLE %I WITH LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
        target_name,
        target_password
      );
    END IF;
  END;
  $$;
`;

const principalStateSql = `
  SELECT
    role.rolname AS role_name,
    role.rolcanlogin AS can_login,
    role.rolinherit AS inherits_roles,
    role.rolsuper AS is_superuser,
    role.rolcreatedb AS creates_database,
    role.rolcreaterole AS creates_role,
    role.rolreplication AS replicates,
    role.rolbypassrls AS bypasses_rls,
    EXISTS (
      SELECT 1 FROM pg_database database WHERE database.datdba = role.oid
    ) AS owns_database,
    EXISTS (
      SELECT 1
      FROM pg_roles inherited
      WHERE inherited.oid <> role.oid
        AND pg_has_role(role.oid, inherited.oid, 'MEMBER')
        AND (
          inherited.rolsuper
          OR inherited.rolcreatedb
          OR inherited.rolcreaterole
          OR inherited.rolreplication
          OR inherited.rolbypassrls
        )
    ) AS has_privileged_membership,
    ARRAY(
      SELECT application_role
      FROM unnest($2::text[]) application_role
      WHERE pg_has_role(role.oid, application_role, 'MEMBER')
      ORDER BY application_role
    ) AS application_memberships
  FROM pg_roles role
  WHERE role.rolname = $1;
`;
