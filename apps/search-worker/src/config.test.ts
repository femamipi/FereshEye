import { describe, expect, it } from 'vitest';
import { parseSearchWorkerConfig } from './config.js';

const valid = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://search:secret@localhost:5432/eagleeye',
  OPENSEARCH_URL: 'http://localhost:9200',
  REDIS_URL: 'redis://localhost:6379',
  SEARCH_WORKER_ID: 'search-worker-1',
};

describe('search worker configuration', () => {
  it('parses bounded operational defaults', () => {
    expect(parseSearchWorkerConfig(valid)).toMatchObject({
      SEARCH_BATCH_SIZE: 250,
      SEARCH_LEASE_SECONDS: 120,
      SEARCH_HEALTH_PORT: 8082,
    });
  });

  it('requires encrypted production dependencies', () => {
    expect(() => parseSearchWorkerConfig({ ...valid, NODE_ENV: 'production' })).toThrow(
      'must require TLS in production',
    );
  });

  it('accepts managed production search with TLS and SigV4 region configuration', () => {
    expect(
      parseSearchWorkerConfig({
        ...valid,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://search:random@database.internal/eagleeye?sslmode=verify-full',
        OPENSEARCH_URL: 'https://search.us-east-1.es.amazonaws.com',
        OPENSEARCH_AWS_REGION: 'us-east-1',
        REDIS_URL: 'rediss://cache.internal:6379',
      }),
    ).toMatchObject({ OPENSEARCH_AWS_REGION: 'us-east-1' });
  });
});
