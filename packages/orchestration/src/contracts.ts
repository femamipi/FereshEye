import { z } from 'zod';

export const orchestrationTopology = {
  exchange: 'eagleeye.acquisition',
  runQueue: 'eagleeye.acquisition.run',
  deadLetterQueue: 'eagleeye.acquisition.dead',
  runRoutingKey: 'acquisition.run',
  deadLetterRoutingKey: 'acquisition.dead',
} as const;

const queueMessageSchema = z
  .object({
    schemaVersion: z.literal(1),
    messageType: z.enum(['acquisition.run', 'acquisition.dead']),
    jobId: z.string().uuid(),
    occurredAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type QueueMessage = z.infer<typeof queueMessageSchema>;

export function parseQueueMessage(input: unknown): QueueMessage {
  return queueMessageSchema.parse(input);
}

export function serializeQueueMessage(message: QueueMessage): Buffer {
  const parsed = parseQueueMessage(message);
  const serialized = Buffer.from(JSON.stringify(parsed), 'utf8');
  if (serialized.byteLength > 1_024) {
    throw new RangeError('Queue message exceeds the 1024-byte limit');
  }
  return serialized;
}

export function deserializeQueueMessage(value: Buffer): QueueMessage {
  if (value.byteLength === 0 || value.byteLength > 1_024) {
    throw new RangeError('Queue message must contain between 1 and 1024 bytes');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value.toString('utf8'));
  } catch {
    throw new TypeError('Queue message must be valid JSON');
  }
  return parseQueueMessage(parsed);
}
