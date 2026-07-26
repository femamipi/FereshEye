import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { unauthorized } from '../errors.js';
import { setVerifiedIdentity, type VerifiedUserIdentity } from './context.js';

export interface OidcVerifierOptions {
  issuer: string;
  audience: string;
  jwksUrl: URL;
  algorithms?: readonly string[];
}

export interface UserTokenVerifier {
  verify(token: string): Promise<VerifiedUserIdentity>;
}

const defaultAlgorithms = ['RS256', 'ES256'] as const;

export class OidcTokenVerifier implements UserTokenVerifier {
  public constructor(
    private readonly options: OidcVerifierOptions,
    private readonly resolveKey: JWTVerifyGetKey = createRemoteJWKSet(options.jwksUrl),
  ) {}

  public async verify(token: string): Promise<VerifiedUserIdentity> {
    const { payload } = await jwtVerify(token, this.resolveKey, {
      issuer: this.options.issuer,
      audience: this.options.audience,
      algorithms: [...(this.options.algorithms ?? defaultAlgorithms)],
      requiredClaims: ['sub', 'iat', 'exp'],
    });

    if (!payload.sub || !payload.iss) {
      throw new joseErrors.JWTClaimValidationFailed(
        'Token is missing required identity claims',
        payload,
        'sub',
        'missing',
      );
    }

    return {
      actorType: 'user',
      issuer: payload.iss,
      subject: payload.sub,
    };
  }
}

export function getBearerToken(request: Request): string {
  const authorization = request.header('authorization');
  const match = authorization?.match(/^Bearer ([^\s]+)$/i);

  if (!match?.[1]) {
    throw unauthorized();
  }

  return match[1];
}

export function authenticateUser(verifier: UserTokenVerifier): RequestHandler {
  return async (request: Request, _response: Response, next: NextFunction) => {
    try {
      setVerifiedIdentity(request, await verifier.verify(getBearerToken(request)));
      next();
    } catch (error) {
      if (error instanceof joseErrors.JOSEError) {
        next(unauthorized('Invalid or expired access token'));
        return;
      }
      next(error);
    }
  };
}
