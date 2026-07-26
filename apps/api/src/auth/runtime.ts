import type { Pool } from 'pg';
import type { SecurityDependencies } from '../app.js';
import type { ApiConfig } from '../config.js';
import { PostgresAuditWriter, type TransactionalDatabase } from './audit.js';
import { PostgresIdentityRepository, type Queryable } from './identity-repository.js';
import { OidcTokenVerifier, type UserTokenVerifier } from './oidc.js';
import { PostgresServiceAccountRepository } from './service-account.js';

function required(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(`${name} is required to initialize authentication`);
  }
  return value;
}

export function createSecurityDependencies(
  config: ApiConfig,
  pool: Pool,
  userTokenVerifier?: UserTokenVerifier,
): SecurityDependencies {
  const queryable: Queryable = {
    query: async (sql, parameters) => {
      const result = await pool.query(sql, parameters);
      return { rows: result.rows as Array<Record<string, unknown>> };
    },
  };
  const transactionalDatabase: TransactionalDatabase = {
    connect: async () => {
      const client = await pool.connect();
      return {
        query: async (sql, parameters) => client.query(sql, parameters),
        release: () => client.release(),
      };
    },
  };

  return {
    userTokenVerifier:
      userTokenVerifier ??
      new OidcTokenVerifier({
        issuer: required(config.AUTH_ISSUER_URL, 'AUTH_ISSUER_URL'),
        audience: required(config.AUTH_AUDIENCE, 'AUTH_AUDIENCE'),
        jwksUrl: new URL(required(config.AUTH_JWKS_URL, 'AUTH_JWKS_URL')),
      }),
    identityRepository: new PostgresIdentityRepository(queryable),
    serviceAccountRepository: new PostgresServiceAccountRepository(queryable),
    auditWriter: new PostgresAuditWriter(transactionalDatabase),
  };
}
