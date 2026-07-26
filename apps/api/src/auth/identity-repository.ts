import { normalizePermissions, type Permission } from './permissions.js';

export interface ResolvedUserIdentity {
  userId: string;
  tenantId: string;
  email: string;
  fullName: string;
  permissions: ReadonlySet<Permission>;
}

export interface IdentityRepository {
  resolveUser(issuer: string, subject: string): Promise<ResolvedUserIdentity | null>;
}

export interface Queryable {
  query(sql: string, parameters?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

interface ResolvedUserRow extends Record<string, unknown> {
  user_id: string;
  tenant_id: string;
  email: string;
  full_name: string;
  role_permissions: unknown[];
}

export class PostgresIdentityRepository implements IdentityRepository {
  public constructor(private readonly database: Queryable) {}

  public async resolveUser(issuer: string, subject: string): Promise<ResolvedUserIdentity | null> {
    const result = await this.database.query(
      `SELECT user_id, tenant_id, email, full_name, role_permissions
       FROM resolve_user_authorization($1, $2);`,
      [issuer, subject],
    );
    const row = result.rows[0] as ResolvedUserRow | undefined;

    return row
      ? {
          userId: row.user_id,
          tenantId: row.tenant_id,
          email: row.email,
          fullName: row.full_name,
          permissions: normalizePermissions(row.role_permissions),
        }
      : null;
  }
}
