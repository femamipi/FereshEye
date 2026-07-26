import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp, type SecurityDependencies } from '../app.js';
import { ApiError } from '../errors.js';
import { authenticatePrincipal } from './principal.js';
import { normalizePermissions, requirePermission, type Permission } from './permissions.js';
import { generateServiceCredential, type ServiceAccountRepository } from './service-account.js';

const tenantId = '20000000-0000-4000-8000-000000000001';
const userPermissions: Record<string, ReadonlySet<Permission>> = {
  analyst: normalizePermissions([
    { properties: ['read', 'review'], deals: ['read', 'write'], admin: false },
  ]),
  viewer: normalizePermissions([{ properties: ['read'], deals: ['read'], admin: false }]),
  principal: normalizePermissions([{ admin: true }]),
};

function securityDependencies(): SecurityDependencies {
  const generated = generateServiceCredential('10000000-0000-4000-8000-000000000001');
  const serviceAccountRepository: ServiceAccountRepository = {
    resolve: vi.fn(async (serviceAccountId) =>
      serviceAccountId === '10000000-0000-4000-8000-000000000001'
        ? {
            serviceAccountId,
            tenantId,
            accountName: 'ingestion-worker',
            credentialHash: generated.credentialHash,
            permissions: new Set(['sources:manage']),
          }
        : null,
    ),
  };

  return {
    userTokenVerifier: {
      verify: vi.fn(async (token) => ({
        actorType: 'user' as const,
        issuer: 'https://identity.eagleeye.test/',
        subject: token,
        claims: {},
      })),
    },
    identityRepository: {
      resolveUser: vi.fn(async (_issuer, subject) => {
        const permissions = userPermissions[subject];
        return permissions
          ? {
              userId: `user-${subject}`,
              tenantId,
              email: `${subject}@example.test`,
              fullName: `${subject} user`,
              permissions,
            }
          : null;
      }),
    },
    serviceAccountRepository,
    auditWriter: {
      write: vi.fn().mockResolvedValue(undefined),
    },
    serviceCredential: generated.credential,
  } as SecurityDependencies & { serviceCredential: string };
}

describe('authenticated API integration', () => {
  it('returns user context and writes its protected-operation audit record', async () => {
    const security = securityDependencies();
    const response = await request(createApp({ security }))
      .get('/auth/me')
      .set('Authorization', 'Bearer analyst')
      .expect(200);

    expect(response.body).toEqual({
      actorType: 'user',
      tenantId,
      actorId: 'user-analyst',
      displayName: 'analyst user',
      permissions: ['deals:read', 'deals:write', 'properties:read', 'properties:review'],
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers.pragma).toBe('no-cache');
    expect(security.auditWriter.write).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId,
        userId: 'user-analyst',
        action: 'auth.context.read',
        outcome: 'attempted',
      }),
    );
    await vi.waitFor(() => {
      expect(security.auditWriter.write).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.context.read',
          outcome: 'succeeded',
        }),
      );
    });
  });

  it('authenticates a service account through the same protected endpoint', async () => {
    const security = securityDependencies() as SecurityDependencies & {
      serviceCredential: string;
    };
    const response = await request(createApp({ security }))
      .get('/auth/me')
      .set('Authorization', `Bearer ${security.serviceCredential}`)
      .expect(200);

    expect(response.body).toMatchObject({
      actorType: 'service_account',
      tenantId,
      actorId: '10000000-0000-4000-8000-000000000001',
      displayName: 'ingestion-worker',
      permissions: ['sources:manage'],
    });
  });

  it('rejects missing and unprovisioned identities', async () => {
    const app = createApp({ security: securityDependencies() });

    await request(app).get('/auth/me').expect(401);
    await request(app).get('/auth/me').set('Authorization', 'Bearer unknown-user').expect(401);
  });

  it('fails closed when audit persistence fails', async () => {
    const security = securityDependencies();
    security.auditWriter.write = vi.fn().mockRejectedValue(new Error('audit unavailable'));

    await request(createApp({ security }))
      .get('/auth/me')
      .set('Authorization', 'Bearer analyst')
      .expect(500);
  });

  it('reports identity-provider availability failures as server errors', async () => {
    const security = securityDependencies();
    security.userTokenVerifier.verify = vi
      .fn()
      .mockRejectedValue(new Error('JWKS endpoint unavailable'));

    await request(createApp({ security }))
      .get('/auth/me')
      .set('Authorization', 'Bearer analyst')
      .expect(500);
  });
});

describe('cross-role authorization matrix', () => {
  function authorizationApp(): express.Express {
    const app = express();
    const security = securityDependencies();
    const authenticate = authenticatePrincipal(security);

    for (const [path, permission] of [
      ['/properties', 'properties:read'],
      ['/deals/write', 'deals:write'],
      ['/offers/approve', 'offers:approve'],
      ['/users/manage', 'users:manage'],
    ] as const) {
      app.get(path, authenticate, requirePermission(permission), (_request, response) => {
        response.status(204).end();
      });
    }

    app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
      void _next;
      const status = error instanceof ApiError ? error.statusCode : 500;
      response.status(status).json({});
    });
    return app;
  }

  it.each([
    ['analyst', '/properties', 204],
    ['analyst', '/deals/write', 204],
    ['analyst', '/users/manage', 403],
    ['viewer', '/properties', 204],
    ['viewer', '/deals/write', 403],
    ['viewer', '/offers/approve', 403],
    ['principal', '/offers/approve', 204],
    ['principal', '/users/manage', 204],
  ])('%s receives %s for %s', async (role, path, expectedStatus) => {
    await request(authorizationApp())
      .get(path)
      .set('Authorization', `Bearer ${role}`)
      .expect(expectedStatus);
  });
});
