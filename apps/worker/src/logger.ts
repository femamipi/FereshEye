import pino from 'pino';

interface LoggerConfig {
  LOG_LEVEL: pino.LevelWithSilent;
  NODE_ENV: string;
  WORKER_ID: string;
}

export function createWorkerLogger(config: LoggerConfig): pino.Logger {
  return pino({
    level: config.LOG_LEVEL,
    base: {
      service: 'eagleeye-worker',
      environment: config.NODE_ENV,
      workerId: config.WORKER_ID,
    },
    redact: {
      paths: [
        'DATABASE_URL',
        'REPLAY_DATABASE_URL',
        'QUEUE_URL',
        'credential',
        'token',
        '*.credential',
        '*.token',
        '*.password',
        'err.config',
      ],
      censor: '[REDACTED]',
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}
