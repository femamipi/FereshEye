import { describe, expect, it, vi } from 'vitest';
import { AcquisitionScheduler } from './scheduler.js';

describe('acquisition scheduler', () => {
  it('uses one deterministic cycle timestamp and reports scheduled work', async () => {
    const job = { jobId: '15000000-0000-4000-8000-000000000001' };
    const repository = {
      scheduleDueJobs: vi.fn().mockResolvedValue([job]),
    };
    const metrics = {
      cycleCompleted: vi.fn(),
    };
    const scheduler = new AcquisitionScheduler(repository as never, 25, metrics);

    await expect(scheduler.runCycle(new Date('2026-07-24T12:00:00.000Z'))).resolves.toEqual([job]);
    expect(repository.scheduleDueJobs).toHaveBeenCalledWith({
      now: '2026-07-24T12:00:00.000Z',
      limit: 25,
    });
    expect(metrics.cycleCompleted).toHaveBeenCalledWith({
      scheduledJobs: 1,
      occurredAt: '2026-07-24T12:00:00.000Z',
    });
  });

  it('rejects unsafe batch limits', () => {
    expect(() => new AcquisitionScheduler({ scheduleDueJobs: vi.fn() } as never, 0)).toThrow(
      'batch size',
    );
  });

  it('uses the database clock when no test clock is supplied', async () => {
    const repository = { scheduleDueJobs: vi.fn().mockResolvedValue([]) };
    const scheduler = new AcquisitionScheduler(repository as never, 10);

    await scheduler.runCycle();

    expect(repository.scheduleDueJobs).toHaveBeenCalledWith({ limit: 10 });
  });
});
