import { describe, expect, it, vi } from 'vitest';
import { PostgresSourceRateLimitCoordinator } from './rate-limit.js';

describe('PostgreSQL source rate-limit coordinator', () => {
  it('reserves a database-coordinated source slot and waits outside network timeout', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ wait_ms: '125.5' }] });
    const sleep = vi.fn().mockResolvedValue(undefined);
    const coordinator = new PostgresSourceRateLimitCoordinator({ query } as never, sleep);
    const signal = new AbortController().signal;

    await coordinator.forSource('13000000-0000-4000-8000-000000000001', 60).wait(signal);

    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0]?.[0]).toContain('reserve_source_acquisition_rate_slot');
    expect(query.mock.calls[0]?.[1]).toEqual(['13000000-0000-4000-8000-000000000001']);
    expect(sleep).toHaveBeenCalledWith(125.5, signal);
  });

  it('rejects invalid configured rates', () => {
    const coordinator = new PostgresSourceRateLimitCoordinator({ query: vi.fn() } as never);
    expect(() => coordinator.forSource('13000000-0000-4000-8000-000000000001', 0)).toThrow(
      'between 1 and 6000',
    );
  });

  it('does not sleep when cancellation occurs during slot reservation', async () => {
    const controller = new AbortController();
    const query = vi.fn().mockImplementation(async () => {
      controller.abort(new Error('cancelled'));
      return { rows: [{ wait_ms: '125.5' }] };
    });
    const sleep = vi.fn().mockResolvedValue(undefined);
    const coordinator = new PostgresSourceRateLimitCoordinator({ query } as never, sleep);

    await expect(
      coordinator.forSource('13000000-0000-4000-8000-000000000001', 60).wait(controller.signal),
    ).rejects.toThrow('cancelled');

    expect(sleep).not.toHaveBeenCalled();
  });
});
