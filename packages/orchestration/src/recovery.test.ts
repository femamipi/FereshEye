import { describe, expect, it, vi } from 'vitest';
import { OrchestrationRecovery } from './recovery.js';

describe('orchestration recovery', () => {
  it('recovers stale outbox leases before expired jobs in bounded batches', async () => {
    const repository = {
      recoverStaleOutbox: vi.fn().mockResolvedValue(3),
      recoverUndispatchedJobs: vi.fn().mockResolvedValue(4),
      recoverExpiredJobs: vi.fn().mockResolvedValue(2),
      purgePublishedOutbox: vi.fn().mockResolvedValue(5),
    };
    const recovery = new OrchestrationRecovery(repository, 50, 300, 30);

    await expect(recovery.runCycle(new Date('2026-07-24T12:00:00.000Z'))).resolves.toEqual({
      recoveredJobs: 2,
      recoveredOutboxMessages: 3,
      recoveredUndispatchedJobs: 4,
      purgedOutboxMessages: 5,
    });
    expect(repository.recoverStaleOutbox).toHaveBeenCalledWith('2026-07-24T12:00:00.000Z');
    expect(repository.recoverExpiredJobs).toHaveBeenCalledWith({
      now: '2026-07-24T12:00:00.000Z',
      limit: 50,
    });
    expect(repository.recoverUndispatchedJobs).toHaveBeenCalledWith({
      now: '2026-07-24T12:00:00.000Z',
      limit: 50,
      visibilityTimeoutSeconds: 300,
    });
    expect(repository.recoverStaleOutbox.mock.invocationCallOrder[0]).toBeLessThan(
      repository.recoverExpiredJobs.mock.invocationCallOrder[0] as number,
    );
    expect(repository.purgePublishedOutbox).toHaveBeenCalledWith({
      retentionDays: 30,
      limit: 50,
    });
  });
});
