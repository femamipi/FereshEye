import { describe, expect, it } from 'vitest';
import { parseReplayConfig, parseWorkerConfig } from './config.js';

const valid = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://worker:secret@localhost:5432/eagleeye',
  QUEUE_URL: 'amqp://worker:secret@localhost:5672',
  WORKER_ID: 'worker-1',
};

describe('worker configuration', () => {
  it('bounds normalization and GIS batches and leases', () => {
    expect(
      parseWorkerConfig({
        DATABASE_URL: 'postgres://worker:secret@localhost/eagleeye',
        QUEUE_URL: 'amqp://worker:secret@localhost',
        NORMALIZATION_BATCH_SIZE: '1000',
        NORMALIZATION_LEASE_SECONDS: '30',
        GIS_BATCH_SIZE: '1000',
        GIS_LEASE_SECONDS: '30',
      }),
    ).toMatchObject({
      NORMALIZATION_BATCH_SIZE: 1000,
      NORMALIZATION_LEASE_SECONDS: 30,
      GIS_BATCH_SIZE: 1000,
      GIS_LEASE_SECONDS: 30,
      AGENT_BATCH_SIZE: 100,
      AGENT_CONCURRENCY: 8,
      AGENT_LEASE_SECONDS: 300,
    });
    expect(() =>
      parseWorkerConfig({
        DATABASE_URL: 'postgres://worker:secret@localhost/eagleeye',
        QUEUE_URL: 'amqp://worker:secret@localhost',
        NORMALIZATION_BATCH_SIZE: '1001',
      }),
    ).toThrow();
    expect(() =>
      parseWorkerConfig({
        DATABASE_URL: 'postgres://worker:secret@localhost/eagleeye',
        QUEUE_URL: 'amqp://worker:secret@localhost',
        GIS_BATCH_SIZE: '1001',
      }),
    ).toThrow();
  });

  it('parses bounded runtime defaults', () => {
    expect(parseWorkerConfig(valid)).toMatchObject({
      WORKER_PREFETCH: 8,
      WORKER_LEASE_SECONDS: 300,
      SCHEDULER_BATCH_SIZE: 100,
      OUTBOX_LEASE_SECONDS: 30,
      OUTBOX_PUBLISH_CONCURRENCY: 16,
      RECOVERY_BATCH_SIZE: 100,
      DISPATCH_VISIBILITY_TIMEOUT_SECONDS: 300,
      OUTBOX_RETENTION_DAYS: 30,
    });
  });

  it('requires encrypted production dependencies', () => {
    expect(() => parseWorkerConfig({ ...valid, NODE_ENV: 'production' })).toThrow();
    expect(
      parseWorkerConfig({
        ...valid,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://worker:secret@database.example/eagleeye?sslmode=verify-full',
        QUEUE_URL: 'amqps://worker:secret@queue.example',
      }),
    ).toMatchObject({ NODE_ENV: 'production' });
  });

  it('rejects unbounded concurrency and malformed broker URLs', () => {
    expect(() => parseWorkerConfig({ ...valid, WORKER_PREFETCH: '101' })).toThrow();
    expect(() =>
      parseWorkerConfig({ ...valid, QUEUE_URL: 'amqp://localhost?vhost=unsafe' }),
    ).toThrow();
  });

  it('parses replay credentials independently from worker and broker credentials', () => {
    expect(
      parseReplayConfig({
        NODE_ENV: 'development',
        REPLAY_DATABASE_URL: 'postgres://operator:secret@localhost:5432/eagleeye',
      }),
    ).toMatchObject({
      REPLAY_DATABASE_URL: 'postgres://operator:secret@localhost:5432/eagleeye',
    });
    expect(() =>
      parseReplayConfig({
        NODE_ENV: 'production',
        REPLAY_DATABASE_URL: 'postgres://operator:secret@database.example/eagleeye',
      }),
    ).toThrow('TLS');
  });
});
