import { describe, expect, it } from 'vitest';
import { parseConfig } from './config.js';

const productionBase = {
  NODE_ENV: 'production',
  AUTH_ENABLED: 'true',
  AUTH_AUDIENCE: 'eagleeye-api',
  DATABASE_URL: 'postgres://runtime:generated-value@database.internal/eagleeye?sslmode=verify-full',
  METRICS_BEARER_TOKEN: 'm'.repeat(32),
  CORS_ORIGINS: 'https://app.eagleeye.example',
} as const;

describe('local evaluation production isolation', () => {
  it('rejects the local Docker OIDC issuer and JWKS endpoint in production', () => {
    expect(() =>
      parseConfig({
        ...productionBase,
        AUTH_ISSUER_URL: 'http://localhost:8080/realms/eagleeye-local',
        AUTH_JWKS_URL: 'http://localhost:8080/realms/eagleeye-local/protocol/openid-connect/certs',
      }),
    ).toThrow('must use HTTPS in production');
  });

  it('retains the hardened production OIDC contract', () => {
    const parsed = parseConfig({
      ...productionBase,
      AUTH_ISSUER_URL: 'https://identity.eagleeye.example/',
      AUTH_JWKS_URL: 'https://identity.eagleeye.example/.well-known/jwks.json',
    });

    expect(parsed).toMatchObject({
      NODE_ENV: 'production',
      AUTH_ENABLED: true,
      AUTH_ISSUER_URL: 'https://identity.eagleeye.example/',
    });
  });
});
