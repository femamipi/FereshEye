import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { unauthorized } from '../errors.js';
import { getVerifiedIdentity, setSecurityContext, type UserSecurityContext } from './context.js';
import type { IdentityRepository, ResolvedUserIdentity } from './identity-repository.js';

export function toUserSecurityContext(
  identity: { issuer: string; subject: string },
  user: ResolvedUserIdentity,
): UserSecurityContext {
  return {
    actorType: 'user',
    issuer: identity.issuer,
    subject: identity.subject,
    userId: user.userId,
    tenantId: user.tenantId,
    email: user.email,
    fullName: user.fullName,
    permissions: user.permissions,
  };
}

export function resolveTenant(identityRepository: IdentityRepository): RequestHandler {
  return async (request: Request, _response: Response, next: NextFunction) => {
    try {
      const identity = getVerifiedIdentity(request);
      if (!identity) {
        next(unauthorized());
        return;
      }

      const user = await identityRepository.resolveUser(identity.issuer, identity.subject);
      if (!user) {
        next(unauthorized('Authenticated identity is not provisioned'));
        return;
      }

      setSecurityContext(request, toUserSecurityContext(identity, user));
      next();
    } catch (error) {
      next(error);
    }
  };
}
