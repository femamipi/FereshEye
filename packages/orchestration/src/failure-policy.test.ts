import { SourceHttpError } from '@eagleeye/acquisition';
import { describe, expect, it, vi } from 'vitest';
import { classifyFailure, DurableFailurePolicy } from './failure-policy.js';

const job = {
  jobId: '15000000-0000-4000-8000-000000000001',
  attemptId: '17000000-0000-4000-8000-000000000001',
  attemptCount: 2,
  maxAttempts: 5,
};

describe('durable failure policy', () => {
  it('schedules a transient failure with bounded deterministic backoff', async () => {
    const repository = {
      getRetryPolicy: vi.fn().mockResolvedValue({
        maxAttempts: 5,
        baseDelayMs: 1_000,
        maximumDelayMs: 60_000,
        jitterRatio: 0.2,
      }),
      recordFailure: vi.fn().mockResolvedValue('retry_scheduled'),
    };
    const policy = new DurableFailurePolicy(
      repository,
      'worker-1',
      () => 0.5,
      () => new Date('2026-07-24T12:00:00.000Z'),
    );

    await expect(
      policy.handle(job as never, new SourceHttpError('provider body must not persist', 503, true)),
    ).resolves.toBe('ack');
    expect(repository.recordFailure).toHaveBeenCalledWith({
      jobId: job.jobId,
      attemptId: job.attemptId,
      workerId: 'worker-1',
      retryable: true,
      retryAt: '2026-07-24T12:00:02.000Z',
      errorSummary: {
        type: 'SourceHttpError',
        status: 503,
        retryable: true,
      },
    });
    expect(JSON.stringify(repository.recordFailure.mock.calls)).not.toContain('provider body');
  });

  it('dead-letters non-retryable and exhausted failures', async () => {
    const repository = {
      getRetryPolicy: vi.fn().mockResolvedValue({
        maxAttempts: 2,
        baseDelayMs: 1_000,
        maximumDelayMs: 60_000,
        jitterRatio: 0.2,
      }),
      recordFailure: vi.fn().mockResolvedValue('dead_lettered'),
    };
    const policy = new DurableFailurePolicy(repository, 'worker-1');

    await policy.handle(job as never, new SourceHttpError('bad request', 400, false));
    expect(repository.recordFailure).toHaveBeenCalledWith(
      expect.objectContaining({ retryable: false, retryAt: null }),
    );

    repository.recordFailure.mockClear();
    await policy.handle(job as never, new SourceHttpError('busy', 503, true));
    expect(repository.recordFailure).toHaveBeenCalledWith(
      expect.objectContaining({ retryable: true, retryAt: null }),
    );
  });

  it('classifies database contention and cancellation without leaking messages', () => {
    expect(
      classifyFailure(Object.assign(new Error('transaction details'), { code: '40001' })),
    ).toEqual({
      retryable: true,
      summary: { type: 'DatabaseError', code: '40001', retryable: true },
    });
    expect(classifyFailure(new DOMException('operator secret', 'AbortError'))).toEqual({
      retryable: false,
      summary: { type: 'AbortError', retryable: false },
    });
  });
});
