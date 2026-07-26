import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { loggerOptions } from './logger.js';

describe('logger redaction', () => {
  it('redacts credentials at supported structured-log depths', () => {
    const messages: string[] = [];
    const stream = {
      write(message: string) {
        messages.push(message);
      },
    };
    const testLogger = pino(loggerOptions, stream);

    testLogger.info({
      credential: 'root-secret',
      actor: { credentialHash: 'nested-hash' },
      context: { actor: { credential: 'deep-secret' } },
    });

    const output = messages.join('');
    expect(output).not.toContain('root-secret');
    expect(output).not.toContain('nested-hash');
    expect(output).not.toContain('deep-secret');
    expect(output).toContain('[REDACTED]');
  });
});
