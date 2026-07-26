import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';

describe('api app', () => {
  it('returns a health response with security and request-id headers', async () => {
    const response = await request(createApp()).get('/health').expect(200);

    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'eagleeye-api',
      version: '0.1.0',
    });
    expect(response.headers['x-request-id']).toBeDefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('allows only configured CORS origins', async () => {
    const allowed = await request(createApp())
      .get('/health')
      .set('Origin', 'http://localhost:5173')
      .expect(200);

    const blocked = await request(createApp())
      .get('/health')
      .set('Origin', 'https://untrusted.example')
      .expect(200);

    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('returns standardized API errors', async () => {
    const response = await request(createApp())
      .get('/missing-route')
      .set('x-request-id', 'test-request-id')
      .expect(404);

    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Resource not found',
        requestId: 'test-request-id',
      },
    });
  });

  it('replaces malformed or oversized incoming request identifiers', async () => {
    const response = await request(createApp())
      .get('/health')
      .set('x-request-id', `invalid request id ${'x'.repeat(200)}`)
      .expect(200);

    expect(response.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it('uses only the explicitly configured number of trusted proxy hops', () => {
    expect(createApp({ trustProxyHops: 2 }).get('trust proxy')).toBe(2);
  });
});
