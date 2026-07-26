import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { ApiMetrics } from './observability.js';

describe('API observability', () => {
  it('reports liveness, dependency readiness, and low-cardinality RED metrics', async () => {
    const metrics = new ApiMetrics();
    const app = createApp({
      metrics,
      readinessCheck: async () => ({ database: true, search: true }),
    });

    await request(app).get('/health/live').expect(200);
    await request(app).get('/missing').expect(404);
    const ready = await request(app).get('/health/ready').expect(200);
    const output = await request(app).get('/metrics').expect(200);

    expect(ready.body).toEqual({
      status: 'ready',
      dependencies: { database: true, search: true },
    });
    expect(output.text).toContain('eagleeye_api_http_requests_total');
    expect(output.text).toContain('route="/health/live"');
    expect(output.text).toContain('route="unmatched"');
    expect(output.text).not.toContain('/missing');
  });

  it('fails readiness closed and conceals protected metrics from unauthorized callers', async () => {
    const app = createApp({
      metrics: new ApiMetrics(),
      metricsBearerToken: 'a'.repeat(32),
      readinessCheck: async () => ({ database: false }),
    });

    await request(app).get('/health/ready').expect(503);
    await request(app).get('/metrics').expect(404);
    await request(app)
      .get('/metrics')
      .set('authorization', `Bearer ${'a'.repeat(32)}`)
      .expect(200);
  });
});
