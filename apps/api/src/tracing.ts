import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { config } from './config.js';
import { logger } from './logger.js';

export interface TracingHandle {
  shutdown: () => Promise<void>;
}

export function startTracing(): TracingHandle {
  if (!config.OTEL_ENABLED) {
    logger.debug('OpenTelemetry tracing disabled');
    return {
      shutdown: async () => undefined,
    };
  }

  const sdk = new NodeSDK({
    serviceName: config.OTEL_SERVICE_NAME,
    instrumentations: [new HttpInstrumentation(), new ExpressInstrumentation()],
  });

  try {
    sdk.start();
    logger.info({ serviceName: config.OTEL_SERVICE_NAME }, 'OpenTelemetry tracing started');
  } catch (error) {
    logger.error({ err: error }, 'OpenTelemetry tracing failed to start');
  }

  return {
    shutdown: async () => {
      try {
        await sdk.shutdown();
      } catch (error) {
        logger.error({ err: error }, 'OpenTelemetry tracing failed to shut down cleanly');
      }
    },
  };
}
