import type { QueueMessage } from './contracts.js';
import type { OrchestrationRepository } from './repository.js';

type OutboxRepository = Pick<
  OrchestrationRepository,
  'claimOutbox' | 'markOutboxPublished' | 'releaseOutbox'
>;

export interface QueuePublisher {
  publish(message: QueueMessage): Promise<void>;
}

export interface OutboxRelayCycleResult {
  claimed: number;
  published: number;
  failed: number;
}

export class OrchestrationOutboxRelay {
  constructor(
    private readonly repository: OutboxRepository,
    private readonly publisher: QueuePublisher,
    private readonly workerId: string,
    private readonly batchSize: number,
    private readonly leaseDurationSeconds: number,
    private readonly now: () => Date = () => new Date(),
    private readonly publishConcurrency = 16,
  ) {
    if (
      !Number.isInteger(publishConcurrency) ||
      publishConcurrency < 1 ||
      publishConcurrency > 100
    ) {
      throw new RangeError('Outbox publish concurrency must be between 1 and 100');
    }
  }

  async runCycle(): Promise<OutboxRelayCycleResult> {
    const messages = await this.repository.claimOutbox({
      workerId: this.workerId,
      limit: this.batchSize,
      leaseDurationSeconds: this.leaseDurationSeconds,
    });
    let published = 0;
    let failed = 0;
    for (let offset = 0; offset < messages.length; offset += this.publishConcurrency) {
      const batch = messages.slice(offset, offset + this.publishConcurrency);
      await Promise.all(
        batch.map(async (message) => {
          try {
            await this.publisher.publish({
              schemaVersion: 1,
              messageType: message.messageType,
              jobId: message.jobId,
              occurredAt: this.now().toISOString(),
            });
            await this.repository.markOutboxPublished(message.outboxId, this.workerId);
            published += 1;
          } catch (error) {
            failed += 1;
            await this.repository.releaseOutbox(
              message.outboxId,
              this.workerId,
              error instanceof Error ? error.name : 'UnknownPublishError',
            );
          }
        }),
      );
    }
    return { claimed: messages.length, published, failed };
  }
}
