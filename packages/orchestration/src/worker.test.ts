import { describe, expect, it, vi } from 'vitest';
import { AcquisitionJobWorker } from './worker.js';

const job = {
  jobId: '15000000-0000-4000-8000-000000000001',
  attemptId: '17000000-0000-4000-8000-000000000001',
  scheduleId: null,
  dataSourceId: '13000000-0000-4000-8000-000000000001',
  streamName: 'parcels',
  jobType: 'incremental',
  status: 'running' as const,
  scheduledFor: '2026-07-24T12:00:00.000Z',
  window: null,
  availableAt: '2026-07-24T12:00:00.000Z',
  attemptCount: 1,
  maxAttempts: 5,
  leaseOwner: 'worker-1',
  leaseExpiresAt: '2026-07-24T12:05:00.000Z',
  correlationId: '16000000-0000-4000-8000-000000000001',
};

describe('acquisition orchestration worker', () => {
  it('claims, executes, durably completes, and then acknowledges a job', async () => {
    const repository = {
      claimJob: vi.fn().mockResolvedValue(job),
      getJob: vi.fn(),
      completeJob: vi.fn().mockResolvedValue(undefined),
    };
    const acquisition = {
      run: vi.fn().mockResolvedValue({
        ingestionJobId: '14000000-0000-4000-8000-000000000001',
        status: 'succeeded',
        pagesRead: 1,
        recordsRead: 1,
        recordsInserted: 1,
        duplicateRecords: 0,
        checkpointVersion: 1,
      }),
    };
    const worker = new AcquisitionJobWorker(repository, acquisition, 'worker-1', 300, vi.fn());

    await expect(worker.process(job.jobId)).resolves.toBe('ack');
    expect(acquisition.run).toHaveBeenCalledWith(
      expect.objectContaining({
        orchestrationJobId: job.jobId,
        orchestrationJobAttemptId: job.attemptId,
      }),
    );
    expect(repository.completeJob).toHaveBeenCalledWith({
      jobId: job.jobId,
      attemptId: job.attemptId,
      workerId: 'worker-1',
    });
  });

  it('acknowledges duplicate terminal deliveries without running acquisition', async () => {
    const repository = {
      claimJob: vi.fn().mockResolvedValue(null),
      getJob: vi.fn().mockResolvedValue({ ...job, status: 'succeeded' }),
      completeJob: vi.fn(),
    };
    const acquisition = { run: vi.fn() };
    const worker = new AcquisitionJobWorker(
      repository as never,
      acquisition,
      'worker-1',
      300,
      vi.fn(),
    );

    await expect(worker.process(job.jobId)).resolves.toBe('ack');
    expect(acquisition.run).not.toHaveBeenCalled();
  });

  it('delegates acquisition failures to the durable failure policy', async () => {
    const failure = new Error('provider unavailable');
    const repository = {
      claimJob: vi.fn().mockResolvedValue(job),
      getJob: vi.fn(),
      completeJob: vi.fn(),
    };
    const acquisition = { run: vi.fn().mockRejectedValue(failure) };
    const onFailure = vi.fn().mockResolvedValue('ack');
    const worker = new AcquisitionJobWorker(repository, acquisition, 'worker-1', 300, onFailure);

    await expect(worker.process(job.jobId)).resolves.toBe('ack');
    expect(onFailure).toHaveBeenCalledWith(job, failure);
  });

  it('aborts work and delegates recovery when a lease heartbeat is lost', async () => {
    vi.useFakeTimers();
    try {
      const leaseFailure = new Error('lease lost');
      const repository = {
        claimJob: vi.fn().mockResolvedValue(job),
        getJob: vi.fn(),
        renewLease: vi.fn().mockRejectedValue(leaseFailure),
        completeJob: vi.fn(),
      };
      const acquisition = {
        run: vi.fn().mockImplementation(
          ({ signal }: { signal: AbortSignal }) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => reject(signal.reason), { once: true });
            }),
        ),
      };
      const onFailure = vi.fn().mockResolvedValue('requeue');
      const worker = new AcquisitionJobWorker(repository, acquisition, 'worker-1', 30, onFailure);

      const processing = worker.process(job.jobId);
      await vi.advanceTimersByTimeAsync(10_000);

      await expect(processing).resolves.toBe('requeue');
      expect(repository.renewLease).toHaveBeenCalledOnce();
      expect(onFailure).toHaveBeenCalledWith(job, leaseFailure);
      expect(repository.completeJob).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
