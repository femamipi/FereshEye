import type { NextFunction, Request, Response } from 'express';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JSONWebKeySet,
  type KeyLike,
} from 'jose';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../errors.js';
import { getVerifiedIdentity } from './context.js';
import { authenticateUser, getBearerToken, OidcTokenVerifier } from './oidc.js';

const issuer = 'https://identity.eagleeye.test/';
const audience = 'eagleeye-api';
let verifier: OidcTokenVerifier;
let privateKey: KeyLike;

beforeAll(async () => {
  const keyPair = await generateKeyPair('RS256');
  privateKey = keyPair.privateKey;
  const publicJwk = await exportJWK(keyPair.publicKey);
  const jwks: JSONWebKeySet = { keys: [{ ...publicJwk, kid: 'test-key', alg: 'RS256' }] };
  verifier = new OidcTokenVerifier(
    {
      issuer,
      audience,
      jwksUrl: new URL(`${issuer}.well-known/jwks.json`),
    },
    createLocalJWKSet(jwks),
  );
});

async function createToken(
  overrides: {
    issuer?: string;
    audience?: string;
    expiration?: string;
  } = {},
): Promise<string> {
  return new SignJWT({ scope: 'openid profile' })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setSubject('identity-provider-user-1')
    .setIssuer(overrides.issuer ?? issuer)
    .setAudience(overrides.audience ?? audience)
    .setIssuedAt()
    .setExpirationTime(overrides.expiration ?? '5m')
    .sign(privateKey);
}

describe('OIDC token verification', () => {
  it('validates an asymmetric access token and preserves its identity', async () => {
    const identity = await verifier.verify(await createToken());

    expect(identity).toMatchObject({
      actorType: 'user',
      issuer,
      subject: 'identity-provider-user-1',
    });
  });

  it.each([
    ['wrong issuer', { issuer: 'https://attacker.invalid/' }],
    ['wrong audience', { audience: 'different-api' }],
    ['expired token', { expiration: '0s' }],
  ])('rejects a %s', async (_label, overrides) => {
    await expect(verifier.verify(await createToken(overrides))).rejects.toBeDefined();
  });

  it('rejects a token signed by an unknown key', async () => {
    const attackerKey = await generateKeyPair('RS256');
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'unknown-key' })
      .setSubject('identity-provider-user-1')
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(attackerKey.privateKey);

    await expect(verifier.verify(token)).rejects.toBeDefined();
  });

  it('rejects tokens that are not yet valid', async () => {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setSubject('identity-provider-user-1')
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setNotBefore('5m')
      .setExpirationTime('10m')
      .sign(privateKey);

    await expect(verifier.verify(token)).rejects.toBeDefined();
  });

  it('rejects a token using an unsupported symmetric algorithm', async () => {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256', kid: 'test-key' })
      .setSubject('identity-provider-user-1')
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('test-only-symmetric-key-with-32-bytes'));

    await expect(verifier.verify(token)).rejects.toBeDefined();
  });

  it.each(['sub', 'iat', 'exp'] as const)('rejects a token missing %s', async (missingClaim) => {
    let builder = new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(issuer)
      .setAudience(audience);
    if (missingClaim !== 'sub') {
      builder = builder.setSubject('identity-provider-user-1');
    }
    if (missingClaim !== 'iat') {
      builder = builder.setIssuedAt();
    }
    if (missingClaim !== 'exp') {
      builder = builder.setExpirationTime('5m');
    }

    await expect(verifier.verify(await builder.sign(privateKey))).rejects.toBeDefined();
  });
});

describe('user authentication middleware', () => {
  it.each([undefined, '', 'Basic credentials', 'Bearer', 'Bearer token with spaces'])(
    'rejects malformed authorization value %s',
    (authorization) => {
      const request = {
        header: vi.fn().mockReturnValue(authorization),
      } as unknown as Request;

      expect(() => getBearerToken(request)).toThrow('Authentication required');
    },
  );

  it('sets the verified identity for a valid bearer token', async () => {
    const request = {
      header: vi.fn().mockReturnValue(`Bearer ${await createToken()}`),
    } as unknown as Request;
    const next = vi.fn() as NextFunction;

    await authenticateUser(verifier)(request, {} as Response, next);

    expect(getVerifiedIdentity(request)?.subject).toBe('identity-provider-user-1');
    expect(next).toHaveBeenCalledWith();
  });

  it('returns a generic unauthorized error without leaking verification details', async () => {
    const request = {
      header: vi.fn().mockReturnValue('Bearer invalid-token'),
    } as unknown as Request;
    const next = vi.fn() as NextFunction;

    await authenticateUser(verifier)(request, {} as Response, next);

    const error = next.mock.calls[0]?.[0];
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Invalid or expired access token',
    });
  });

  it('propagates identity-provider availability failures as server errors', async () => {
    const failure = new Error('JWKS endpoint unavailable');
    const request = {
      header: vi.fn().mockReturnValue('Bearer syntactically-valid-token'),
    } as unknown as Request;
    const next = vi.fn() as NextFunction;

    await authenticateUser({
      verify: vi.fn().mockRejectedValue(failure),
    })(request, {} as Response, next);

    expect(next).toHaveBeenCalledWith(failure);
  });
});
