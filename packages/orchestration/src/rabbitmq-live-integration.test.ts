import { randomUUID } from 'node:crypto';
import { connect } from 'amqplib';
import { describe, expect, it } from 'vitest';
import { orchestrationTopology } from './contracts.js';
import { RabbitMqTransport } from './rabbitmq.js';

const runLive = process.env.RUN_QUEUE_INTEGRATION === '1';
const queueUrl = process.env.QUEUE_URL;

describe.skipIf(!runLive)('RabbitMQ orchestration live integration', () => {
  it('declares topology, confirms a persistent publish, delivers, acknowledges, and closes', async () => {
    if (!queueUrl) {
      throw new Error('QUEUE_URL is required when RUN_QUEUE_INTEGRATION=1');
    }

    const transport = await RabbitMqTransport.connect(queueUrl, { prefetch: 1 });
    const jobId = randomUUID();
    let resolveDelivery: ((value: string) => void) | undefined;
    const delivered = new Promise<string>((resolve) => {
      resolveDelivery = resolve;
    });

    try {
      await transport.consumeRun(async (message) => {
        if (message.jobId === jobId) {
          resolveDelivery?.(message.jobId);
        }
        return 'ack';
      });
      await transport.publish({
        schemaVersion: 1,
        messageType: 'acquisition.run',
        jobId,
        occurredAt: new Date().toISOString(),
      });

      await expect(delivered).resolves.toBe(jobId);
    } finally {
      await transport.close();
    }
  }, 10_000);

  it('rejects a confirmed mandatory publish when its route is missing', async () => {
    if (!queueUrl) {
      throw new Error('QUEUE_URL is required when RUN_QUEUE_INTEGRATION=1');
    }

    const transport = await RabbitMqTransport.connect(queueUrl, {
      prefetch: 1,
      publishTimeoutMs: 5_000,
    });
    const administration = await connect(queueUrl);
    const channel = await administration.createChannel();
    try {
      await channel.unbindQueue(
        orchestrationTopology.runQueue,
        orchestrationTopology.exchange,
        orchestrationTopology.runRoutingKey,
      );
      await expect(
        transport.publish({
          schemaVersion: 1,
          messageType: 'acquisition.run',
          jobId: randomUUID(),
          occurredAt: new Date().toISOString(),
        }),
      ).rejects.toThrow('unroutable');
    } finally {
      await channel.bindQueue(
        orchestrationTopology.runQueue,
        orchestrationTopology.exchange,
        orchestrationTopology.runRoutingKey,
      );
      await channel.close();
      await administration.close();
      await transport.close();
    }
  }, 10_000);
});
