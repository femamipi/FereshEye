import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import type { ConsumeMessage } from 'amqplib';
import { orchestrationTopology, serializeQueueMessage } from './contracts.js';
import { RabbitMqTransport } from './rabbitmq.js';

function harness() {
  let deliveryHandler: ((delivery: ConsumeMessage | null) => void) | undefined;
  const publisher = Object.assign(new EventEmitter(), {
    assertExchange: vi.fn().mockResolvedValue({}),
    publish: vi.fn(
      (
        _exchange: string,
        _routingKey: string,
        _content: Buffer,
        _options: unknown,
        callback: (error: Error | null) => void,
      ) => {
        callback(null);
        return true;
      },
    ),
  });
  const consumer = Object.assign(new EventEmitter(), {
    assertExchange: vi.fn().mockResolvedValue({}),
    assertQueue: vi.fn().mockResolvedValue({ queue: orchestrationTopology.runQueue }),
    bindQueue: vi.fn().mockResolvedValue({}),
    prefetch: vi.fn().mockResolvedValue({}),
    consume: vi.fn().mockImplementation(async (_queue, handler) => {
      deliveryHandler = handler;
      return { consumerTag: 'consumer-1' };
    }),
    ack: vi.fn(),
    nack: vi.fn(),
    cancel: vi.fn().mockResolvedValue({}),
  });
  const connection = Object.assign(new EventEmitter(), {
    createConfirmChannel: vi.fn().mockResolvedValue(publisher),
    createChannel: vi.fn().mockResolvedValue(consumer),
    close: vi.fn().mockResolvedValue(undefined),
  });

  return {
    publisher,
    consumer,
    connection,
    deliver(delivery: ConsumeMessage) {
      deliveryHandler?.(delivery);
    },
  };
}

function delivery(content: Buffer): ConsumeMessage {
  return {
    content,
    fields: {
      consumerTag: 'consumer-1',
      deliveryTag: 1,
      redelivered: false,
      exchange: orchestrationTopology.exchange,
      routingKey: orchestrationTopology.runRoutingKey,
    },
    properties: {
      contentType: 'application/json',
      contentEncoding: 'utf-8',
      headers: {},
      deliveryMode: 2,
      priority: undefined,
      correlationId: undefined,
      replyTo: undefined,
      expiration: undefined,
      messageId: undefined,
      timestamp: undefined,
      type: undefined,
      userId: undefined,
      appId: undefined,
      clusterId: undefined,
    },
  };
}

describe('RabbitMQ orchestration transport', () => {
  it('declares durable topology and publishes persistent confirmed messages', async () => {
    const test = harness();
    const transport = await RabbitMqTransport.connect(
      'amqp://worker:secret@localhost:5672',
      { prefetch: 8 },
      async () => test.connection as never,
    );
    const message = {
      schemaVersion: 1 as const,
      messageType: 'acquisition.run' as const,
      jobId: randomUUID(),
      occurredAt: '2026-07-24T12:00:00.000Z',
    };

    await transport.publish(message);

    expect(test.consumer.assertQueue).toHaveBeenCalledTimes(2);
    expect(test.consumer.prefetch).toHaveBeenCalledWith(8, false);
    expect(test.publisher.publish).toHaveBeenCalledWith(
      orchestrationTopology.exchange,
      orchestrationTopology.runRoutingKey,
      expect.any(Buffer),
      expect.objectContaining({
        persistent: true,
        mandatory: true,
        messageId: message.jobId,
        correlationId: expect.any(String),
        timestamp: 1_784_894_400,
      }),
      expect.any(Function),
    );
  });

  it('rejects mandatory messages returned as unroutable before publisher confirmation', async () => {
    const test = harness();
    let confirm: ((error: Error | null) => void) | undefined;
    test.publisher.publish.mockImplementation(
      (_exchange, _routingKey, _content, options, callback) => {
        confirm = callback;
        queueMicrotask(() => {
          const returned = delivery(Buffer.from('{}'));
          returned.properties.correlationId = String(
            (options as { correlationId?: string }).correlationId,
          );
          test.publisher.emit('return', returned);
          confirm?.(null);
        });
        return true;
      },
    );
    const transport = await RabbitMqTransport.connect(
      'amqp://localhost',
      { prefetch: 1 },
      async () => test.connection as never,
    );

    await expect(
      transport.publish({
        schemaVersion: 1,
        messageType: 'acquisition.run',
        jobId: randomUUID(),
        occurredAt: '2026-07-24T12:00:00.000Z',
      }),
    ).rejects.toThrow('unroutable');
  });

  it('reports unexpected broker closure and rejects later publishes', async () => {
    const test = harness();
    const transport = await RabbitMqTransport.connect(
      'amqp://localhost',
      { prefetch: 1 },
      async () => test.connection as never,
    );
    const unavailable = vi.fn();
    transport.onUnavailable(unavailable);

    test.connection.emit('close');

    expect(unavailable).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'RabbitMqUnavailableError' }),
    );
    await expect(
      transport.publish({
        schemaVersion: 1,
        messageType: 'acquisition.run',
        jobId: randomUUID(),
        occurredAt: '2026-07-24T12:00:00.000Z',
      }),
    ).rejects.toThrow('connection closed');
  });

  it('acknowledges only after successful handling and dead-letters malformed messages', async () => {
    const test = harness();
    const transport = await RabbitMqTransport.connect(
      'amqp://localhost',
      { prefetch: 1 },
      async () => test.connection as never,
    );
    const handler = vi.fn().mockResolvedValue('ack');
    await transport.consumeRun(handler);
    const message = {
      schemaVersion: 1 as const,
      messageType: 'acquisition.run' as const,
      jobId: randomUUID(),
      occurredAt: '2026-07-24T12:00:00.000Z',
    };
    const validDelivery = delivery(serializeQueueMessage(message));

    test.deliver(validDelivery);
    await vi.waitFor(() => expect(test.consumer.ack).toHaveBeenCalledWith(validDelivery));
    expect(handler).toHaveBeenCalledWith(message);

    const malformedDelivery = delivery(Buffer.from('not-json'));
    test.deliver(malformedDelivery);
    await vi.waitFor(() =>
      expect(test.consumer.nack).toHaveBeenCalledWith(malformedDelivery, false, false),
    );
  });

  it('requeues handler infrastructure failures and validates connection settings', async () => {
    const test = harness();
    const transport = await RabbitMqTransport.connect(
      'amqps://localhost',
      { prefetch: 2 },
      async () => test.connection as never,
    );
    await transport.consumeRun(async () => {
      throw new Error('database unavailable');
    });
    const queuedDelivery = delivery(
      serializeQueueMessage({
        schemaVersion: 1,
        messageType: 'acquisition.run',
        jobId: randomUUID(),
        occurredAt: '2026-07-24T12:00:00.000Z',
      }),
    );

    test.deliver(queuedDelivery);
    await vi.waitFor(() =>
      expect(test.consumer.nack).toHaveBeenCalledWith(queuedDelivery, false, true),
    );
    await transport.close();
    expect(test.consumer.cancel).toHaveBeenCalledWith('consumer-1');

    await expect(
      RabbitMqTransport.connect('https://localhost', { prefetch: 1 }, async () => {
        throw new Error('must not connect');
      }),
    ).rejects.toThrow('AMQP URL');
  });

  it('cancels consumption and drains active deliveries before closing', async () => {
    const test = harness();
    const transport = await RabbitMqTransport.connect(
      'amqp://localhost',
      { prefetch: 1 },
      async () => test.connection as never,
    );
    let finish: (() => void) | undefined;
    await transport.consumeRun(
      () =>
        new Promise((resolve) => {
          finish = () => resolve('ack');
        }),
    );
    test.deliver(
      delivery(
        serializeQueueMessage({
          schemaVersion: 1,
          messageType: 'acquisition.run',
          jobId: randomUUID(),
          occurredAt: '2026-07-24T12:00:00.000Z',
        }),
      ),
    );
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));

    const closing = transport.close();
    await vi.waitFor(() => expect(test.consumer.cancel).toHaveBeenCalledOnce());
    expect(test.connection.close).not.toHaveBeenCalled();
    finish?.();
    await closing;

    expect(test.consumer.ack).toHaveBeenCalledOnce();
    expect(test.connection.close).toHaveBeenCalledOnce();
  });
});
