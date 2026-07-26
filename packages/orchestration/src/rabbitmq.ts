import { randomUUID } from 'node:crypto';
import {
  connect,
  type Channel,
  type ChannelModel,
  type ConfirmChannel,
  type ConsumeMessage,
} from 'amqplib';
import {
  deserializeQueueMessage,
  orchestrationTopology,
  serializeQueueMessage,
  type QueueMessage,
} from './contracts.js';

export type DeliveryDisposition = 'ack' | 'requeue' | 'dead-letter';
export type QueueMessageHandler = (message: QueueMessage) => Promise<DeliveryDisposition>;

export interface RabbitMqTransportOptions {
  prefetch: number;
  publishTimeoutMs?: number;
}

type ConnectionFactory = (url: string) => Promise<ChannelModel>;
type UnavailableHandler = (error: Error) => void;

interface PendingPublish {
  reject(error: Error): void;
  resolve(): void;
  timer: NodeJS.Timeout;
}

export class RabbitMqUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RabbitMqUnavailableError';
  }
}

export class RabbitMqUnroutableError extends Error {
  constructor() {
    super('RabbitMQ returned an unroutable mandatory message');
    this.name = 'RabbitMqUnroutableError';
  }
}

export class RabbitMqTransport {
  private consumerTag: string | null = null;
  private readonly activeDeliveries = new Set<Promise<void>>();
  private readonly pendingPublishes = new Map<string, PendingPublish>();
  private readonly unavailableHandlers = new Set<UnavailableHandler>();
  private unavailableError: Error | null = null;
  private closing = false;

  private constructor(
    private readonly connection: ChannelModel,
    private readonly publisher: ConfirmChannel,
    private readonly consumer: Channel,
    private readonly publishTimeoutMs: number,
  ) {
    this.connection.on('error', (error: Error) => this.markUnavailable(error));
    this.connection.on('close', () =>
      this.markUnavailable(new RabbitMqUnavailableError('RabbitMQ connection closed')),
    );
    this.publisher.on('error', (error: Error) => this.markUnavailable(error));
    this.publisher.on('close', () =>
      this.markUnavailable(new RabbitMqUnavailableError('RabbitMQ publisher channel closed')),
    );
    this.publisher.on('return', (delivery: ConsumeMessage) => this.handleReturnedMessage(delivery));
    this.consumer.on('error', (error: Error) => this.markUnavailable(error));
    this.consumer.on('close', () =>
      this.markUnavailable(new RabbitMqUnavailableError('RabbitMQ consumer channel closed')),
    );
  }

  static async connect(
    queueUrl: string,
    options: RabbitMqTransportOptions,
    connectionFactory: ConnectionFactory = connect,
  ): Promise<RabbitMqTransport> {
    assertQueueUrl(queueUrl);
    if (!Number.isInteger(options.prefetch) || options.prefetch < 1 || options.prefetch > 100) {
      throw new RangeError('RabbitMQ prefetch must be an integer between 1 and 100');
    }
    const publishTimeoutMs = options.publishTimeoutMs ?? 30_000;
    if (
      !Number.isInteger(publishTimeoutMs) ||
      publishTimeoutMs < 1_000 ||
      publishTimeoutMs > 120_000
    ) {
      throw new RangeError('RabbitMQ publish timeout must be an integer between 1000 and 120000');
    }

    const connection = await connectionFactory(queueUrl);
    const publisher = await connection.createConfirmChannel();
    const consumer = await connection.createChannel();
    const transport = new RabbitMqTransport(connection, publisher, consumer, publishTimeoutMs);
    try {
      await transport.initialize(options.prefetch);
      return transport;
    } catch (error) {
      await connection.close().catch(() => undefined);
      throw error;
    }
  }

  async publish(message: QueueMessage): Promise<void> {
    if (this.unavailableError) {
      throw this.unavailableError;
    }
    if (this.closing) {
      throw new RabbitMqUnavailableError('RabbitMQ transport is closing');
    }
    const routingKey =
      message.messageType === 'acquisition.run'
        ? orchestrationTopology.runRoutingKey
        : orchestrationTopology.deadLetterRoutingKey;
    const content = serializeQueueMessage(message);
    const correlationId = randomUUID();

    await new Promise<void>((resolve, reject) => {
      const settle = (error?: Error) => {
        const pending = this.pendingPublishes.get(correlationId);
        if (!pending) {
          return;
        }
        clearTimeout(pending.timer);
        this.pendingPublishes.delete(correlationId);
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      };
      const timer = setTimeout(
        () =>
          settle(
            new RabbitMqUnavailableError(
              `RabbitMQ publish confirmation exceeded ${this.publishTimeoutMs}ms`,
            ),
          ),
        this.publishTimeoutMs,
      );
      this.pendingPublishes.set(correlationId, {
        resolve: () => settle(),
        reject: (error) => settle(error),
        timer,
      });
      try {
        this.publisher.publish(
          orchestrationTopology.exchange,
          routingKey,
          content,
          {
            persistent: true,
            contentType: 'application/json',
            contentEncoding: 'utf-8',
            messageId: message.jobId,
            correlationId,
            type: message.messageType,
            timestamp: Math.floor(Date.parse(message.occurredAt) / 1_000),
            mandatory: true,
          },
          (error) => {
            if (error) {
              settle(error instanceof Error ? error : new Error('RabbitMQ publish was rejected'));
              return;
            }
            settle();
          },
        );
      } catch (error) {
        settle(error instanceof Error ? error : new Error('RabbitMQ publish failed'));
      }
    });
  }

  onUnavailable(handler: UnavailableHandler): () => void {
    this.unavailableHandlers.add(handler);
    if (this.unavailableError) {
      queueMicrotask(() => handler(this.unavailableError as Error));
    }
    return () => this.unavailableHandlers.delete(handler);
  }

  async consumeRun(handler: QueueMessageHandler): Promise<void> {
    if (this.consumerTag) {
      throw new Error('RabbitMQ run consumer is already active');
    }

    const result = await this.consumer.consume(
      orchestrationTopology.runQueue,
      (delivery) => {
        if (delivery) {
          const active = this.handleDelivery(delivery, handler);
          this.activeDeliveries.add(active);
          void active.then(
            () => this.activeDeliveries.delete(active),
            () => this.activeDeliveries.delete(active),
          );
        }
      },
      { noAck: false },
    );
    this.consumerTag = result.consumerTag;
  }

  async close(): Promise<void> {
    if (this.closing) {
      return;
    }
    this.closing = true;
    await this.stopConsuming().catch(() => undefined);
    await Promise.allSettled([...this.activeDeliveries]);
    for (const pending of this.pendingPublishes.values()) {
      pending.reject(new RabbitMqUnavailableError('RabbitMQ transport closed during publish'));
    }
    await this.connection.close().catch(() => undefined);
  }

  async stopConsuming(): Promise<void> {
    if (this.consumerTag) {
      await this.consumer.cancel(this.consumerTag);
      this.consumerTag = null;
    }
  }

  private async initialize(prefetch: number): Promise<void> {
    await this.publisher.assertExchange(orchestrationTopology.exchange, 'direct', {
      durable: true,
      autoDelete: false,
    });
    await this.consumer.assertExchange(orchestrationTopology.exchange, 'direct', {
      durable: true,
      autoDelete: false,
    });
    await this.consumer.assertQueue(orchestrationTopology.deadLetterQueue, {
      durable: true,
      autoDelete: false,
      exclusive: false,
      arguments: { 'x-queue-type': 'quorum' },
    });
    await this.consumer.bindQueue(
      orchestrationTopology.deadLetterQueue,
      orchestrationTopology.exchange,
      orchestrationTopology.deadLetterRoutingKey,
    );
    await this.consumer.assertQueue(orchestrationTopology.runQueue, {
      durable: true,
      autoDelete: false,
      exclusive: false,
      deadLetterExchange: orchestrationTopology.exchange,
      deadLetterRoutingKey: orchestrationTopology.deadLetterRoutingKey,
      arguments: { 'x-queue-type': 'quorum', 'x-delivery-limit': 5 },
    });
    await this.consumer.bindQueue(
      orchestrationTopology.runQueue,
      orchestrationTopology.exchange,
      orchestrationTopology.runRoutingKey,
    );
    await this.consumer.prefetch(prefetch, false);
  }

  private async handleDelivery(
    delivery: ConsumeMessage,
    handler: QueueMessageHandler,
  ): Promise<void> {
    let message: QueueMessage;
    try {
      message = deserializeQueueMessage(delivery.content);
      if (message.messageType !== 'acquisition.run') {
        throw new TypeError('Run queue received a non-run message');
      }
    } catch {
      this.safeNack(delivery, false);
      return;
    }

    try {
      const disposition = await handler(message);
      if (disposition === 'ack') {
        this.safeAck(delivery);
      } else {
        this.safeNack(delivery, disposition === 'requeue');
      }
    } catch {
      this.safeNack(delivery, true);
    }
  }

  private handleReturnedMessage(delivery: ConsumeMessage): void {
    const correlationId = delivery.properties.correlationId;
    if (correlationId) {
      this.pendingPublishes.get(correlationId)?.reject(new RabbitMqUnroutableError());
    }
  }

  private markUnavailable(error: Error): void {
    if (this.closing || this.unavailableError) {
      return;
    }
    this.unavailableError =
      error instanceof RabbitMqUnavailableError
        ? error
        : new RabbitMqUnavailableError(error.name || 'RabbitMQ unavailable');
    for (const pending of this.pendingPublishes.values()) {
      pending.reject(this.unavailableError);
    }
    for (const handler of this.unavailableHandlers) {
      handler(this.unavailableError);
    }
  }

  private safeAck(delivery: ConsumeMessage): void {
    try {
      this.consumer.ack(delivery);
    } catch {
      // A closed channel automatically requeues its unacknowledged deliveries.
    }
  }

  private safeNack(delivery: ConsumeMessage, requeue: boolean): void {
    try {
      this.consumer.nack(delivery, false, requeue);
    } catch {
      // A closed channel automatically requeues its unacknowledged deliveries.
    }
  }
}

function assertQueueUrl(queueUrl: string): void {
  const parsed = new URL(queueUrl);
  if (
    !['amqp:', 'amqps:'].includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.search ||
    parsed.hash
  ) {
    throw new TypeError('QUEUE_URL must be an AMQP URL without query parameters or fragments');
  }
}
