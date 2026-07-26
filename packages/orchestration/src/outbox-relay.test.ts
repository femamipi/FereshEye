import { describe, expect, it, vi } from 'vitest';
import { OrchestrationOutboxRelay } from './outbox-relay.js';

describe('orchestration outbox relay', () => {
  it('marks a message published only after broker confirmation', async () => {
    const repository = {
      claimOutbox: vi.fn().mockResolvedValue([
        {
          outboxId: '18000000-0000-4000-8000-000000000001',
          jobId: '15000000-0000-4000-8000-000000000001',
          messageType: 'acquisition.run',
        },
      ]),
      markOutboxPublished: vi.fn(),
      releaseOutbox: vi.fn(),
    };
    const publisher = { publish: vi.fn().mockResolvedValue(undefined) };
    const relay = new OrchestrationOutboxRelay(
      repository,
      publisher,
      'relay-1',
      25,
      30,
      () => new Date('2026-07-24T12:00:00.000Z'),
    );

    await expect(relay.runCycle()).resolves.toEqual({
      claimed: 1,
      published: 1,
      failed: 0,
    });
    expect(publisher.publish).toHaveBeenCalledWith({
      schemaVersion: 1,
      messageType: 'acquisition.run',
      jobId: '15000000-0000-4000-8000-000000000001',
      occurredAt: '2026-07-24T12:00:00.000Z',
    });
    expect(repository.markOutboxPublished).toHaveBeenCalledOnce();
    expect(repository.releaseOutbox).not.toHaveBeenCalled();
  });

  it('returns failed confirms to pending without persisting broker details', async () => {
    const repository = {
      claimOutbox: vi.fn().mockResolvedValue([
        {
          outboxId: '18000000-0000-4000-8000-000000000001',
          jobId: '15000000-0000-4000-8000-000000000001',
          messageType: 'acquisition.run',
        },
      ]),
      markOutboxPublished: vi.fn(),
      releaseOutbox: vi.fn(),
    };
    const publisher = { publish: vi.fn().mockRejectedValue(new Error('secret broker address')) };
    const relay = new OrchestrationOutboxRelay(repository, publisher, 'relay-1', 25, 30);

    await expect(relay.runCycle()).resolves.toEqual({
      claimed: 1,
      published: 0,
      failed: 1,
    });
    expect(repository.releaseOutbox).toHaveBeenCalledWith(
      '18000000-0000-4000-8000-000000000001',
      'relay-1',
      'Error',
    );
    expect(JSON.stringify(repository.releaseOutbox.mock.calls)).not.toContain('secret broker');
  });

  it('publishes a claimed batch with bounded concurrency', async () => {
    const messages = Array.from({ length: 5 }, (_, index) => ({
      outboxId: `18000000-0000-4000-8000-00000000000${index}`,
      jobId: `15000000-0000-4000-8000-00000000000${index}`,
      messageType: 'acquisition.run' as const,
    }));
    let active = 0;
    let maximumActive = 0;
    const publisher = {
      publish: vi.fn(async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
      }),
    };
    const repository = {
      claimOutbox: vi.fn().mockResolvedValue(messages),
      markOutboxPublished: vi.fn(),
      releaseOutbox: vi.fn(),
    };
    const relay = new OrchestrationOutboxRelay(
      repository,
      publisher,
      'relay-1',
      25,
      30,
      () => new Date('2026-07-24T12:00:00.000Z'),
      2,
    );

    await expect(relay.runCycle()).resolves.toEqual({
      claimed: 5,
      published: 5,
      failed: 0,
    });
    expect(maximumActive).toBe(2);
  });
});
