import { describe, expect, it } from 'vitest';
import { getWorkerHealthResponse } from './health.js';

describe('worker health server', () => {
  it('separates liveness from dependency readiness', async () => {
    expect(getWorkerHealthResponse('GET', '/health/live', false)).toMatchObject({
      status: 200,
    });
    expect(getWorkerHealthResponse('GET', '/health/ready', false)).toMatchObject({
      status: 503,
    });
    expect(getWorkerHealthResponse('GET', '/health/ready', true)).toMatchObject({
      status: 200,
    });
    expect(getWorkerHealthResponse('POST', '/health/ready', true)).toMatchObject({
      status: 405,
    });
    expect(getWorkerHealthResponse('GET', '/metrics', true)).toMatchObject({
      status: 200,
      body: expect.stringContaining('eagleeye_worker_ready 1'),
      contentType: 'text/plain; version=0.0.4',
    });
  });
});
