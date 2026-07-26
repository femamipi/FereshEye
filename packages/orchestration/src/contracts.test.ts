import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  deserializeQueueMessage,
  orchestrationTopology,
  parseQueueMessage,
  serializeQueueMessage,
} from './contracts.js';

describe('orchestration queue contracts', () => {
  const message = {
    schemaVersion: 1 as const,
    messageType: 'acquisition.run' as const,
    jobId: randomUUID(),
    occurredAt: '2026-07-24T12:00:00.000Z',
  };

  it('round-trips a minimal versioned job identifier message', () => {
    expect(deserializeQueueMessage(serializeQueueMessage(message))).toEqual(message);
  });

  it('rejects unknown fields, versions, and oversized payloads', () => {
    expect(() => parseQueueMessage({ ...message, credential: 'secret' })).toThrow();
    expect(() => parseQueueMessage({ ...message, schemaVersion: 2 })).toThrow();
    expect(() => deserializeQueueMessage(Buffer.alloc(1_025, 1))).toThrow('1024 bytes');
  });

  it('uses separate durable run and dead-letter routes', () => {
    expect(orchestrationTopology.runQueue).not.toBe(orchestrationTopology.deadLetterQueue);
    expect(orchestrationTopology.runRoutingKey).not.toBe(
      orchestrationTopology.deadLetterRoutingKey,
    );
  });
});
