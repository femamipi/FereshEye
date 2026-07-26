import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { ApiError } from '../errors.js';
import { getSecurityContext, setVerifiedIdentity, type VerifiedUserIdentity } from './context.js';
import {
  PostgresIdentityRepository,
  type IdentityRepository,
  type Queryable,
} from './identity-repository.js';
import { resolveTenant } from './tenant.js';

const verifiedIdentity: VerifiedUserIdentity = {
  actorType: 'user',
  issuer: 'https://identity.eagleeye.test/',
  subject: 'provider-user-1',
  claims: {},
};

describe('Postgres identity repository', () => {
  it('uses a parameterized resolver and maps only account context', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          user_id: 'user-1',
          tenant_id: 'tenant-1',
          email: 'analyst@example.test',
          full_name: 'Acquisition Analyst',
          role_permissions: [{ properties: ['read', 'review'], admin: false }],
        },
      ],
    });
    const repository = new PostgresIdentityRepository({ query } as Queryable);

    await expect(
      repository.resolveUser(verifiedIdentity.issuer, verifiedIdentity.subject),
    ).resolves.toEqual({
      userId: 'user-1',
      tenantId: 'tenant-1',
      email: 'analyst@example.test',
      fullName: 'Acquisition Analyst',
      permissions: new Set(['properties:read', 'properties:review']),
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('resolve_user_authorization($1, $2)'),
      [verifiedIdentity.issuer, verifiedIdentity.subject],
    );
  });
});

describe('tenant resolution middleware', () => {
  it('resolves tenant context from the verified provider identity', async () => {
    const request = {} as Request;
    setVerifiedIdentity(request, verifiedIdentity);
    const repository: IdentityRepository = {
      resolveUser: vi.fn().mockResolvedValue({
        userId: 'user-1',
        tenantId: 'tenant-1',
        email: 'analyst@example.test',
        fullName: 'Acquisition Analyst',
        permissions: new Set(['properties:read']),
      }),
    };
    const next = vi.fn() as NextFunction;

    await resolveTenant(repository)(request, {} as Response, next);

    expect(getSecurityContext(request)).toMatchObject({
      actorType: 'user',
      userId: 'user-1',
      tenantId: 'tenant-1',
    });
    expect(next).toHaveBeenCalledWith();
  });

  it('does not accept an unprovisioned identity', async () => {
    const request = {} as Request;
    setVerifiedIdentity(request, verifiedIdentity);
    const repository: IdentityRepository = {
      resolveUser: vi.fn().mockResolvedValue(null),
    };
    const next = vi.fn() as NextFunction;

    await resolveTenant(repository)(request, {} as Response, next);

    expect(next.mock.calls[0]?.[0]).toMatchObject<ApiError>({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Authenticated identity is not provisioned',
    });
  });
});
