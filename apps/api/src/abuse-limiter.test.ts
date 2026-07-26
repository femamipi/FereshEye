import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AbuseLimiter } from './abuse-limiter.js';

describe('abuse limiter', () => {
  it('bounds protected requests, emits retry guidance, and resets its fixed window', async () => {
    let now = 1_000;
    const app = express();
    app.set('trust proxy', 1);
    app.use(new AbuseLimiter({ limit: 2, windowMs: 1_000, now: () => now }).middleware());
    app.get('/v1/properties', (_request, response) => response.sendStatus(204));
    app.get('/health/live', (_request, response) => response.sendStatus(204));
    app.use(
      (
        error: { statusCode: number; code: string },
        _request: express.Request,
        response: express.Response,
        next: express.NextFunction,
      ) => {
        void next;
        response.status(error.statusCode).json({ code: error.code });
      },
    );

    await request(app).get('/v1/properties').set('x-forwarded-for', '192.0.2.1').expect(204);
    await request(app).get('/v1/properties').set('x-forwarded-for', '192.0.2.1').expect(204);
    const rejected = await request(app)
      .get('/v1/properties')
      .set('x-forwarded-for', '192.0.2.1')
      .expect(429);
    await request(app).get('/health/live').set('x-forwarded-for', '192.0.2.1').expect(204);

    expect(rejected.body).toEqual({ code: 'RATE_LIMITED' });
    expect(rejected.headers['retry-after']).toBe('1');
    now += 1_000;
    await request(app).get('/v1/properties').set('x-forwarded-for', '192.0.2.1').expect(204);
  });
});
