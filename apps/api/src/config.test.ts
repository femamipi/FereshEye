import { describe, expect, it } from 'vitest';
import { parseConfig } from './config.js';

describe('API configuration', () => {
  it('parses false boolean environment values correctly', () => {
    const parsed = parseConfig({
      NODE_ENV: 'test',
      AUTH_ENABLED: 'false',
      OTEL_ENABLED: 'false',
    });

    expect(parsed.AUTH_ENABLED).toBe(false);
    expect(parsed.OTEL_ENABLED).toBe(false);
    expect(parsed.TRUST_PROXY_HOPS).toBe(0);
  });

  it('accepts only a bounded explicit trusted-proxy hop count', () => {
    expect(parseConfig({ NODE_ENV: 'test', TRUST_PROXY_HOPS: '2' }).TRUST_PROXY_HOPS).toBe(2);
    expect(() => parseConfig({ NODE_ENV: 'test', TRUST_PROXY_HOPS: '11' })).toThrow();
  });

  it('requires OIDC and database settings when authentication is enabled', () => {
    expect(() =>
      parseConfig({
        NODE_ENV: 'test',
        AUTH_ENABLED: 'true',
      }),
    ).toThrow();
  });

  it('prevents production startup with authentication disabled', () => {
    expect(() =>
      parseConfig({
        NODE_ENV: 'production',
        AUTH_ENABLED: 'false',
      }),
    ).toThrow('AUTH_ENABLED must be true in production');
  });

  it('requires a protected metrics endpoint in production', () => {
    expect(() =>
      parseConfig({
        NODE_ENV: 'production',
        AUTH_ENABLED: 'true',
        AUTH_ISSUER_URL: 'https://identity.internal/',
        AUTH_AUDIENCE: 'eagleeye-api',
        AUTH_JWKS_URL: 'https://identity.internal/jwks.json',
        DATABASE_URL: 'postgres://runtime:secret@database.internal/eagleeye',
      }),
    ).toThrow('METRICS_BEARER_TOKEN is required in production');
  });

  it('requires a TLS OTLP collector when production tracing is enabled', () => {
    expect(() =>
      parseConfig({
        NODE_ENV: 'production',
        AUTH_ENABLED: 'true',
        AUTH_ISSUER_URL: 'https://identity.internal/',
        AUTH_AUDIENCE: 'eagleeye-api',
        AUTH_JWKS_URL: 'https://identity.internal/jwks.json',
        DATABASE_URL: 'postgres://runtime:secret@database.internal/eagleeye',
        METRICS_BEARER_TOKEN: 'm'.repeat(32),
        OTEL_ENABLED: 'true',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector.internal:4318',
      }),
    ).toThrow('OTEL_EXPORTER_OTLP_ENDPOINT must use HTTPS in production');
  });

  it('requires HTTPS identity endpoints in production', () => {
    expect(() =>
      parseConfig({
        NODE_ENV: 'production',
        AUTH_ENABLED: 'true',
        AUTH_ISSUER_URL: 'http://identity.internal/',
        AUTH_AUDIENCE: 'eagleeye-api',
        AUTH_JWKS_URL: 'http://identity.internal/jwks.json',
        DATABASE_URL: 'postgres://runtime:secret@database.internal/eagleeye',
      }),
    ).toThrow('must use HTTPS in production');
  });

  it('requires complete search dependencies when search is enabled', () => {
    expect(() =>
      parseConfig({
        NODE_ENV: 'test',
        AUTH_ENABLED: 'false',
        SEARCH_ENABLED: 'true',
      }),
    ).toThrow('SEARCH_ENABLED requires authentication');
  });

  it('requires encrypted search dependencies in production', () => {
    expect(() =>
      parseConfig({
        NODE_ENV: 'production',
        AUTH_ENABLED: 'true',
        AUTH_ISSUER_URL: 'https://identity.internal/',
        AUTH_AUDIENCE: 'eagleeye-api',
        AUTH_JWKS_URL: 'https://identity.internal/jwks.json',
        DATABASE_URL: 'postgres://runtime:secret@database.internal/eagleeye',
        SEARCH_ENABLED: 'true',
        OPENSEARCH_URL: 'http://search.internal:9200',
        REDIS_URL: 'redis://cache.internal:6379',
        SEARCH_CURSOR_SECRET: 'a-production-cursor-secret-with-32-bytes',
      }),
    ).toThrow('must use HTTPS in production');
  });

  it('accepts a fully hardened production configuration', () => {
    const parsed = parseConfig({
      NODE_ENV: 'production',
      AUTH_ENABLED: 'true',
      AUTH_ISSUER_URL: 'https://identity.internal/',
      AUTH_AUDIENCE: 'eagleeye-api',
      AUTH_JWKS_URL: 'https://identity.internal/jwks.json',
      DATABASE_URL:
        'postgres://runtime:random-value@database.internal/eagleeye?sslmode=verify-full',
      METRICS_BEARER_TOKEN: 'm'.repeat(32),
      CORS_ORIGINS: 'https://app.eagleeye.example',
    });

    expect(parsed.NODE_ENV).toBe('production');
    expect(parsed.API_RATE_LIMIT_PER_MINUTE).toBe(600);
  });
});
