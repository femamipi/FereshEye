import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { ApiError } from '../errors.js';
import { setSecurityContext } from './context.js';
import { normalizePermissions, requirePermission, type Permission } from './permissions.js';

function requestWithPermissions(permissions: Permission[]): Request {
  const request = {} as Request;
  setSecurityContext(request, {
    actorType: 'user',
    issuer: 'https://identity.eagleeye.test/',
    subject: 'user-subject',
    userId: 'user-1',
    tenantId: 'tenant-1',
    email: 'analyst@example.test',
    fullName: 'Acquisition Analyst',
    permissions: new Set(permissions),
  });
  return request;
}

describe('permission normalization', () => {
  it('maps valid role documents to the closed permission catalog', () => {
    const permissions = normalizePermissions([
      {
        properties: ['read', 'review', 'unknown'],
        deals: ['read', 'write'],
        users: 'manage',
        untrusted: ['grant'],
      },
    ]);

    expect([...permissions].sort()).toEqual([
      'deals:read',
      'deals:write',
      'properties:read',
      'properties:review',
    ]);
  });

  it('grants the catalog to explicit administrators but ignores malformed documents', () => {
    expect(normalizePermissions([{ admin: true }]).size).toBeGreaterThan(5);
    expect(normalizePermissions([null, [], 'admin', { admin: 'true' }])).toEqual(new Set());
  });
});

describe('RBAC permission middleware', () => {
  it('allows a granted operation', () => {
    const next = vi.fn() as NextFunction;

    requirePermission('properties:read')(
      requestWithPermissions(['properties:read']),
      {} as Response,
      next,
    );

    expect(next).toHaveBeenCalledWith();
  });

  it('denies a missing permission without exposing role details', () => {
    const next = vi.fn() as NextFunction;

    requirePermission('users:manage')(
      requestWithPermissions(['properties:read']),
      {} as Response,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject<ApiError>({
      statusCode: 403,
      code: 'FORBIDDEN',
      message: 'Permission denied',
    });
  });
});
