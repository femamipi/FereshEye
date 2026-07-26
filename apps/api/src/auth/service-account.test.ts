import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ApiError } from '../errors.js';
import { getSecurityContext } from './context.js';
import {
  authenticateServiceAccount,
  generateServiceCredential,
  hashServiceCredential,
  PostgresServiceAccountRepository,
  type ServiceAccountRepository,
} from './service-account.js';

describe('service credential generation', () => {
  it('generates a 256-bit opaque secret and a one-way fixed-length hash', () => {
    const accountId = randomUUID();
    const generated = generateServiceCredential(accountId);

    expect(generated.credential).toMatch(new RegExp(`^ee_sa_${accountId}\\.[A-Za-z0-9_-]{43}$`));
    expect(generated.credentialHash).toHaveLength(32);
    expect(generated.credentialHash.toString('utf8')).not.toContain(generated.credential);
    expect(hashServiceCredential(generated.credential)).toEqual(generated.credentialHash);
  });
});

describe('Postgres service account repository', () => {
  it('uses the restricted resolver and normalizes account permissions', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          service_account_id: '10000000-0000-4000-8000-000000000001',
          tenant_id: '20000000-0000-4000-8000-000000000001',
          account_name: 'ingestion-worker',
          credential_hash: Buffer.alloc(32),
          permissions: { properties: ['read'], sources: ['manage'] },
        },
      ],
    });
    const repository = new PostgresServiceAccountRepository({ query });

    const account = await repository.resolve('10000000-0000-4000-8000-000000000001');

    expect(account?.permissions).toEqual(new Set(['properties:read', 'sources:manage']));
    expect(query).toHaveBeenCalledWith(expect.stringContaining('resolve_service_account($1)'), [
      '10000000-0000-4000-8000-000000000001',
    ]);
  });
});

describe('service account middleware', () => {
  it('accepts a matching active service credential', async () => {
    const generated = generateServiceCredential('10000000-0000-4000-8000-000000000001');
    const repository: ServiceAccountRepository = {
      resolve: vi.fn().mockResolvedValue({
        serviceAccountId: '10000000-0000-4000-8000-000000000001',
        tenantId: '20000000-0000-4000-8000-000000000001',
        accountName: 'ingestion-worker',
        credentialHash: generated.credentialHash,
        permissions: new Set(['sources:manage']),
      }),
    };
    const request = {
      header: vi.fn().mockReturnValue(`Bearer ${generated.credential}`),
    } as unknown as Request;
    const next = vi.fn() as NextFunction;

    await authenticateServiceAccount(repository)(request, {} as Response, next);

    expect(getSecurityContext(request)).toMatchObject({
      actorType: 'service_account',
      tenantId: '20000000-0000-4000-8000-000000000001',
      accountName: 'ingestion-worker',
    });
    expect(next).toHaveBeenCalledWith();
  });

  it.each(['malformed', 'wrong secret'])(
    'rejects a %s credential generically',
    async (caseName) => {
      const generated = generateServiceCredential('10000000-0000-4000-8000-000000000001');
      const presented =
        caseName === 'malformed'
          ? 'not-a-service-credential'
          : `${generated.credential.slice(0, -1)}x`;
      const repository: ServiceAccountRepository = {
        resolve: vi.fn().mockResolvedValue({
          serviceAccountId: '10000000-0000-4000-8000-000000000001',
          tenantId: '20000000-0000-4000-8000-000000000001',
          accountName: 'ingestion-worker',
          credentialHash: generated.credentialHash,
          permissions: new Set(),
        }),
      };
      const request = {
        header: vi.fn().mockReturnValue(`Bearer ${presented}`),
      } as unknown as Request;
      const next = vi.fn() as NextFunction;

      await authenticateServiceAccount(repository)(request, {} as Response, next);

      expect(next.mock.calls[0]?.[0]).toMatchObject<ApiError>({
        statusCode: 401,
        code: 'UNAUTHORIZED',
        message: 'Invalid service credential',
      });
    },
  );
});
