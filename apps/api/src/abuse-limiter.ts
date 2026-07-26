import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { API_ERROR_CODES } from '@eagleeye/shared';
import { ApiError } from './errors.js';

interface WindowState {
  count: number;
  startedAt: number;
}

export interface AbuseLimiterOptions {
  limit: number;
  windowMs?: number;
  maxClients?: number;
  now?: () => number;
}

export class AbuseLimiter {
  private readonly clients = new Map<string, WindowState>();
  private readonly windowMs: number;
  private readonly maxClients: number;
  private readonly now: () => number;

  public constructor(private readonly options: AbuseLimiterOptions) {
    this.windowMs = options.windowMs ?? 60_000;
    this.maxClients = options.maxClients ?? 50_000;
    this.now = options.now ?? Date.now;
    if (options.limit < 1 || this.windowMs < 1 || this.maxClients < 1) {
      throw new RangeError('Abuse limiter bounds must be positive');
    }
  }

  public middleware(): RequestHandler {
    return (request: Request, response: Response, next: NextFunction) => {
      if (!request.path.startsWith('/v1') && !request.path.startsWith('/auth')) {
        next();
        return;
      }
      const now = this.now();
      const key = request.ip ?? 'unknown';
      let state = this.clients.get(key);
      if (!state || now - state.startedAt >= this.windowMs) {
        if (!state && this.clients.size >= this.maxClients) {
          this.clients.delete(this.clients.keys().next().value as string);
        }
        state = { count: 0, startedAt: now };
        this.clients.set(key, state);
      }
      state.count += 1;
      const remaining = Math.max(0, this.options.limit - state.count);
      const resetSeconds = Math.max(1, Math.ceil((state.startedAt + this.windowMs - now) / 1000));
      response.setHeader('RateLimit-Limit', String(this.options.limit));
      response.setHeader('RateLimit-Remaining', String(remaining));
      response.setHeader('RateLimit-Reset', String(resetSeconds));
      if (state.count > this.options.limit) {
        response.setHeader('Retry-After', String(resetSeconds));
        next(new ApiError(429, API_ERROR_CODES.RATE_LIMITED, 'Request rate limit exceeded'));
        return;
      }
      next();
    };
  }
}
