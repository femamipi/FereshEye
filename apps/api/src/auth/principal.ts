import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { errors as joseErrors } from 'jose';
import { unauthorized } from '../errors.js';
import { setSecurityContext } from './context.js';
import type { IdentityRepository } from './identity-repository.js';
import { getBearerToken, type UserTokenVerifier } from './oidc.js';
import {
  resolveServiceCredential,
  toServiceSecurityContext,
  type ServiceAccountRepository,
} from './service-account.js';
import { toUserSecurityContext } from './tenant.js';

export interface PrincipalAuthenticationDependencies {
  userTokenVerifier: UserTokenVerifier;
  identityRepository: IdentityRepository;
  serviceAccountRepository: ServiceAccountRepository;
}

export function authenticatePrincipal(
  dependencies: PrincipalAuthenticationDependencies,
): RequestHandler {
  return async (request: Request, _response: Response, next: NextFunction) => {
    try {
      const token = getBearerToken(request);

      if (token.startsWith('ee_sa_')) {
        const account = await resolveServiceCredential(
          dependencies.serviceAccountRepository,
          token,
        );
        if (!account) {
          next(unauthorized('Invalid service credential'));
          return;
        }

        setSecurityContext(request, toServiceSecurityContext(account));
        next();
        return;
      }

      let identity;
      try {
        identity = await dependencies.userTokenVerifier.verify(token);
      } catch (error) {
        if (error instanceof joseErrors.JOSEError) {
          next(unauthorized('Invalid or expired access token'));
          return;
        }
        throw error;
      }

      const user = await dependencies.identityRepository.resolveUser(
        identity.issuer,
        identity.subject,
      );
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
