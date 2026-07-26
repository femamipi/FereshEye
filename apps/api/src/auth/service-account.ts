import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { unauthorized } from '../errors.js';
import { setSecurityContext, type ServiceSecurityContext } from './context.js';
import { getBearerToken } from './oidc.js';
import { normalizePermissions, type Permission } from './permissions.js';
import type { Queryable } from './identity-repository.js';

const credentialPattern =
  /^ee_sa_([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43,})$/i;

export interface ResolvedServiceAccount {
  serviceAccountId: string;
  tenantId: string;
  accountName: string;
  credentialHash: Buffer;
  permissions: ReadonlySet<Permission>;
}

export interface ServiceAccountRepository {
  resolve(serviceAccountId: string): Promise<ResolvedServiceAccount | null>;
}

interface ServiceAccountRow extends Record<string, unknown> {
  service_account_id: string;
  tenant_id: string;
  account_name: string;
  credential_hash: Buffer;
  permissions: unknown;
}

export class PostgresServiceAccountRepository implements ServiceAccountRepository {
  public constructor(private readonly database: Queryable) {}

  public async resolve(serviceAccountId: string): Promise<ResolvedServiceAccount | null> {
    const result = await this.database.query(
      `SELECT service_account_id, tenant_id, account_name, credential_hash, permissions
       FROM resolve_service_account($1);`,
      [serviceAccountId],
    );
    const row = result.rows[0] as ServiceAccountRow | undefined;

    return row
      ? {
          serviceAccountId: row.service_account_id,
          tenantId: row.tenant_id,
          accountName: row.account_name,
          credentialHash: row.credential_hash,
          permissions: normalizePermissions([row.permissions]),
        }
      : null;
  }
}

export interface GeneratedServiceCredential {
  credential: string;
  credentialHash: Buffer;
}

export function toServiceSecurityContext(account: ResolvedServiceAccount): ServiceSecurityContext {
  return {
    actorType: 'service_account',
    serviceAccountId: account.serviceAccountId,
    tenantId: account.tenantId,
    accountName: account.accountName,
    permissions: account.permissions,
  };
}

export function hashServiceCredential(credential: string): Buffer {
  return createHash('sha256').update(credential, 'utf8').digest();
}

export function generateServiceCredential(serviceAccountId: string): GeneratedServiceCredential {
  const credential = `ee_sa_${serviceAccountId}.${randomBytes(32).toString('base64url')}`;
  return {
    credential,
    credentialHash: hashServiceCredential(credential),
  };
}

function credentialMatches(credential: string, expectedHash: Buffer): boolean {
  const actualHash = hashServiceCredential(credential);
  return actualHash.length === expectedHash.length && timingSafeEqual(actualHash, expectedHash);
}

export async function resolveServiceCredential(
  repository: ServiceAccountRepository,
  credential: string,
): Promise<ResolvedServiceAccount | null> {
  const match = credential.match(credentialPattern);
  const serviceAccountId = match?.[1];
  if (!serviceAccountId) {
    return null;
  }

  const account = await repository.resolve(serviceAccountId);
  return account && credentialMatches(credential, account.credentialHash) ? account : null;
}

export function authenticateServiceAccount(repository: ServiceAccountRepository): RequestHandler {
  return async (request: Request, _response: Response, next: NextFunction) => {
    try {
      const credential = getBearerToken(request);
      const account = await resolveServiceCredential(repository, credential);
      if (!account) {
        next(unauthorized('Invalid service credential'));
        return;
      }

      setSecurityContext(request, toServiceSecurityContext(account));
      next();
    } catch (error) {
      next(error);
    }
  };
}
