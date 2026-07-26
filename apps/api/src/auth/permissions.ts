import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { API_ERROR_CODES } from '@eagleeye/shared';
import { ApiError, unauthorized } from '../errors.js';
import { getSecurityContext } from './context.js';

export const PERMISSIONS = [
  'properties:read',
  'properties:review',
  'properties:score',
  'deals:read',
  'deals:write',
  'offers:approve',
  'data:export',
  'users:manage',
  'sources:manage',
  'models:deploy',
  'audit:read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const permissionCatalog = new Set<string>(PERMISSIONS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizePermissions(roleDocuments: readonly unknown[]): ReadonlySet<Permission> {
  const grants = new Set<Permission>();

  for (const document of roleDocuments) {
    if (!isRecord(document)) {
      continue;
    }

    if (document.admin === true) {
      for (const permission of PERMISSIONS) {
        grants.add(permission);
      }
    }

    for (const [resource, actions] of Object.entries(document)) {
      if (!Array.isArray(actions)) {
        continue;
      }

      for (const action of actions) {
        const candidate = `${resource}:${String(action)}`;
        if (permissionCatalog.has(candidate)) {
          grants.add(candidate as Permission);
        }
      }
    }
  }

  return grants;
}

export function requirePermission(permission: Permission): RequestHandler {
  return (request: Request, _response: Response, next: NextFunction) => {
    const context = getSecurityContext(request);
    if (!context) {
      next(unauthorized());
      return;
    }

    if (!context.permissions.has(permission)) {
      next(new ApiError(403, API_ERROR_CODES.FORBIDDEN, 'Permission denied'));
      return;
    }

    next();
  };
}
