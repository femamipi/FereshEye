import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import {
  API_ERROR_CODES,
  type AuthenticatedActorResponse,
  type HealthResponse,
} from '@eagleeye/shared';
import { auditProtectedOperation, type AuditWriter } from './auth/audit.js';
import { getSecurityContext } from './auth/context.js';
import {
  authenticatePrincipal,
  type PrincipalAuthenticationDependencies,
} from './auth/principal.js';
import { getAllowedCorsOrigins } from './config.js';
import { AbuseLimiter } from './abuse-limiter.js';
import { ApiError, normalizeApiError, notFound, toApiErrorResponse } from './errors.js';
import { createCoreRouter, type CoreApiDependencies } from './core/routes.js';
import { logger } from './logger.js';
import { ApiMetrics, metricsAuthorization, type ReadinessCheck } from './observability.js';
import { getRequestId, normalizeRequestId, setRequestId } from './request-context.js';

export interface SecurityDependencies extends PrincipalAuthenticationDependencies {
  auditWriter: AuditWriter;
}

export interface AppOptions {
  security?: SecurityDependencies;
  coreApi?: CoreApiDependencies;
  trustProxyHops?: number;
  metrics?: ApiMetrics;
  metricsBearerToken?: string;
  readinessCheck?: ReadinessCheck;
  rateLimitPerMinute?: number;
}

function authenticatedActorResponse(request: Request): AuthenticatedActorResponse {
  const context = getSecurityContext(request);
  if (!context) {
    throw new ApiError(500, API_ERROR_CODES.INTERNAL_ERROR, 'Security context unavailable');
  }

  return {
    actorType: context.actorType,
    tenantId: context.tenantId,
    actorId: context.actorType === 'user' ? context.userId : context.serviceAccountId,
    displayName: context.actorType === 'user' ? context.fullName : context.accountName,
    permissions: [...context.permissions].sort(),
  };
}

export function createApp(options: AppOptions = {}): express.Express {
  const app = express();
  const metrics = options.metrics ?? new ApiMetrics();
  const allowedCorsOrigins = getAllowedCorsOrigins();
  app.set('trust proxy', options.trustProxyHops ?? 0);

  app.use((request, response, next) => {
    const incomingRequestId = request.header('x-request-id');
    setRequestId(request, normalizeRequestId(incomingRequestId));
    response.setHeader('x-request-id', getRequestId(request));
    next();
  });

  app.use(
    pinoHttp({
      logger,
      genReqId: (request: Request) => getRequestId(request),
    }),
  );
  app.use(metrics.middleware());
  app.use(
    new AbuseLimiter({
      limit: options.rateLimitPerMinute ?? 600,
    }).middleware(),
  );
  app.use(helmet());
  app.use(
    cors({
      origin: allowedCorsOrigins,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_request: Request, response: Response<HealthResponse>) => {
    response.status(200).json({
      status: 'ok',
      service: 'eagleeye-api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    });
  });
  app.get('/health/live', (_request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json({ status: 'ok' });
  });
  app.get('/health/ready', async (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    try {
      const dependencies = options.readinessCheck ? await options.readinessCheck() : {};
      const ready = Object.values(dependencies).every(Boolean);
      response.status(ready ? 200 : 503).json({
        status: ready ? 'ready' : 'not_ready',
        dependencies,
      });
    } catch (error) {
      next(error);
    }
  });
  app.get('/metrics', metricsAuthorization(options.metricsBearerToken), (_request, response) => {
    response.type('text/plain; version=0.0.4').send(metrics.render());
  });

  if (options.security) {
    app.get(
      '/auth/me',
      (_request: Request, response: Response, next: NextFunction) => {
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('Pragma', 'no-cache');
        next();
      },
      authenticatePrincipal(options.security),
      auditProtectedOperation(options.security.auditWriter, {
        action: 'auth.context.read',
        resourceType: 'authentication_context',
      }),
      (request: Request, response: Response<AuthenticatedActorResponse>) => {
        response.status(200).json(authenticatedActorResponse(request));
      },
    );

    if (options.coreApi) {
      app.use('/v1', createCoreRouter(options.security, options.coreApi));
    }
  }

  app.use((_request, _response, next) => {
    next(notFound());
  });

  app.use((error: unknown, request: Request, response: Response, next: NextFunction) => {
    void next;
    const apiError = normalizeApiError(error);

    const requestId = getRequestId(request);

    if (apiError.statusCode >= 500) {
      request.log.error({ err: error, requestId }, apiError.message);
    } else {
      request.log.warn(
        { code: apiError.code, statusCode: apiError.statusCode, requestId },
        apiError.message,
      );
    }
    response.status(apiError.statusCode).json(toApiErrorResponse(apiError, requestId));
  });

  return app;
}
