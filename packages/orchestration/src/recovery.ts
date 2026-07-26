import type { OrchestrationRepository } from './repository.js';

type RecoveryRepository = Pick<
  OrchestrationRepository,
  'purgePublishedOutbox' | 'recoverExpiredJobs' | 'recoverStaleOutbox' | 'recoverUndispatchedJobs'
>;

export interface RecoveryCycleResult {
  recoveredJobs: number;
  recoveredOutboxMessages: number;
  recoveredUndispatchedJobs: number;
  purgedOutboxMessages: number;
}

export class OrchestrationRecovery {
  constructor(
    private readonly repository: RecoveryRepository,
    private readonly batchSize: number,
    private readonly dispatchVisibilityTimeoutSeconds: number,
    private readonly outboxRetentionDays: number,
  ) {
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
      throw new RangeError('Recovery batch size must be an integer between 1 and 1000');
    }
    if (
      !Number.isInteger(dispatchVisibilityTimeoutSeconds) ||
      dispatchVisibilityTimeoutSeconds < 30 ||
      dispatchVisibilityTimeoutSeconds > 3_600
    ) {
      throw new RangeError('Dispatch visibility timeout must be between 30 and 3600 seconds');
    }
    if (
      !Number.isInteger(outboxRetentionDays) ||
      outboxRetentionDays < 1 ||
      outboxRetentionDays > 3_650
    ) {
      throw new RangeError('Outbox retention days must be between 1 and 3650');
    }
  }

  async runCycle(now?: Date): Promise<RecoveryCycleResult> {
    if (now && Number.isNaN(now.getTime())) {
      throw new TypeError('Recovery cycle time must be valid');
    }
    const timestamp = now?.toISOString();
    const recoveredOutboxMessages = await this.repository.recoverStaleOutbox(timestamp);
    const recoveredUndispatchedJobs = await this.repository.recoverUndispatchedJobs({
      ...(timestamp ? { now: timestamp } : {}),
      limit: this.batchSize,
      visibilityTimeoutSeconds: this.dispatchVisibilityTimeoutSeconds,
    });
    const recoveredJobs = await this.repository.recoverExpiredJobs({
      ...(timestamp ? { now: timestamp } : {}),
      limit: this.batchSize,
    });
    const purgedOutboxMessages = await this.repository.purgePublishedOutbox({
      retentionDays: this.outboxRetentionDays,
      limit: this.batchSize,
    });
    return {
      recoveredJobs,
      recoveredOutboxMessages,
      recoveredUndispatchedJobs,
      purgedOutboxMessages,
    };
  }
}
