import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { API_ERROR_CODES } from '@eagleeye/shared';
import { type AuditRecord } from '../auth/audit.js';
import { getSecurityContext } from '../auth/context.js';
import { ApiError } from '../errors.js';
import { getRequestId } from '../request-context.js';

export function asyncHandler(
  handler: (request: Request, response: Response) => Promise<void>,
): RequestHandler {
  return (request, response, next: NextFunction) => {
    void handler(request, response).catch(next);
  };
}

export function parseRequest<Schema extends z.ZodTypeAny>(
  schema: Schema,
  value: unknown,
): z.infer<Schema> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError(
      400,
      API_ERROR_CODES.VALIDATION_ERROR,
      'Request validation failed',
      result.error.flatten(),
    );
  }
  return result.data;
}

export const propertyIdParamsSchema = z.object({
  propertyId: z.string().uuid(),
});

export function requireUserId(request: Request): string {
  const context = getSecurityContext(request);
  if (!context || context.actorType !== 'user') {
    throw new ApiError(403, API_ERROR_CODES.FORBIDDEN, 'A human user is required');
  }
  return context.userId;
}

export function mutationAudit(
  request: Request,
  action: string,
  resourceType: string,
  resourceId?: string,
): AuditRecord {
  const context = getSecurityContext(request);
  if (!context) {
    throw new ApiError(500, API_ERROR_CODES.INTERNAL_ERROR, 'Security context unavailable');
  }

  return {
    tenantId: context.tenantId,
    ...(context.actorType === 'user'
      ? { userId: context.userId }
      : { serviceAccountId: context.serviceAccountId }),
    actorType: context.actorType,
    action,
    resourceType,
    resourceId,
    requestId: getRequestId(request),
    ipAddress: request.ip,
    userAgent: request.header('user-agent'),
    complianceRelevant: false,
    outcome: 'succeeded',
    metadata: {
      method: request.method,
      path: request.path,
      authorization: 'granted',
    },
  };
}
