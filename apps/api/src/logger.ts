import { trace } from '@opentelemetry/api';
import pino from 'pino';
import { config } from './config.js';

export const loggerOptions: pino.LoggerOptions = {
  level: config.LOG_LEVEL,
  base: {
    service: 'eagleeye-api',
    environment: config.NODE_ENV,
  },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers.set-cookie',
      'credential',
      'credentialHash',
      '*.credential',
      '*.credentialHash',
      '*.*.credential',
      '*.*.credentialHash',
    ],
    censor: '[REDACTED]',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  mixin: () => {
    const context = trace.getActiveSpan()?.spanContext();
    return context ? { traceId: context.traceId, spanId: context.spanId } : {};
  },
};

export const logger = pino(loggerOptions);
