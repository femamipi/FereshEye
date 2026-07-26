import {
  CheckpointConflictError,
  SourceHttpError,
  SourceNotApprovedError,
} from '@eagleeye/acquisition';
import type { DeliveryDisposition } from './rabbitmq.js';
import type { OrchestrationJob, OrchestrationRepository } from './repository.js';
import { calculateRetryDelayMs } from './retry-policy.js';

type FailureRepository = Pick<OrchestrationRepository, 'getRetryPolicy' | 'recordFailure'>;

interface ClassifiedFailure {
  retryable: boolean;
  summary: Record<string, string | number | boolean | null>;
}

export class DurableFailurePolicy {
  constructor(
    private readonly repository: FailureRepository,
    private readonly workerId: string,
    private readonly random: () => number = Math.random,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async handle(job: OrchestrationJob, error: unknown): Promise<DeliveryDisposition> {
    if (!job.attemptId) {
      throw new TypeError('A claimed orchestration attempt is required');
    }
    const classified = classifyFailure(error);
    const policy = await this.repository.getRetryPolicy(job.jobId);
    const mayRetry = classified.retryable && job.attemptCount < policy.maxAttempts;
    const retryAt = mayRetry
      ? new Date(
          this.now().getTime() + calculateRetryDelayMs(policy, job.attemptCount, this.random),
        ).toISOString()
      : null;
    await this.repository.recordFailure({
      jobId: job.jobId,
      attemptId: job.attemptId,
      workerId: this.workerId,
      retryable: classified.retryable,
      retryAt,
      errorSummary: classified.summary,
    });
    return 'ack';
  }
}

export function classifyFailure(error: unknown): ClassifiedFailure {
  if (error instanceof SourceHttpError) {
    return {
      retryable: error.retryable,
      summary: {
        type: error.name,
        status: error.status,
        retryable: error.retryable,
      },
    };
  }
  if (error instanceof CheckpointConflictError) {
    return {
      retryable: true,
      summary: { type: error.name, retryable: true },
    };
  }
  if (error instanceof SourceNotApprovedError) {
    return {
      retryable: false,
      summary: { type: error.name, retryable: false },
    };
  }
  if (error instanceof AggregateError) {
    const retryable = error.errors.some((item) => classifyFailure(item).retryable);
    return {
      retryable,
      summary: { type: 'AggregateError', retryable },
    };
  }
  if (isAbortError(error)) {
    return {
      retryable: false,
      summary: { type: 'AbortError', retryable: false },
    };
  }
  const databaseCode = getDatabaseErrorCode(error);
  if (databaseCode) {
    const retryable =
      databaseCode.startsWith('08') ||
      ['40001', '40P01', '53300', '57P01', '57P02', '57P03'].includes(databaseCode);
    return {
      retryable,
      summary: { type: 'DatabaseError', code: databaseCode, retryable },
    };
  }
  return {
    retryable: false,
    summary: {
      type: error instanceof Error ? error.name : 'UnknownError',
      retryable: false,
    },
  };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function getDatabaseErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return null;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : null;
}
