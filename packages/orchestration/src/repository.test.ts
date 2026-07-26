import { describe, expect, it, vi } from 'vitest';
import { OrchestrationRepository } from './repository.js';

describe('orchestration repository', () => {
  it('creates a job and run outbox event atomically', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 1 });
    const release = vi.fn();
    const repository = new OrchestrationRepository({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query, release }),
    } as never);

    const jobId = await repository.createJob({
      dataSourceId: '13000000-0000-4000-8000-000000000001',
      streamName: 'parcels',
      scheduledFor: '2026-07-24T12:00:00.000Z',
      maxAttempts: 5,
    });

    expect(jobId).toMatch(/^[0-9a-f-]{36}$/);
    expect(query.mock.calls.map((call) => call[0])).toEqual([
      'BEGIN;',
      expect.stringContaining('INSERT INTO orchestration_jobs'),
      expect.stringContaining('INSERT INTO orchestration_outbox'),
      'COMMIT;',
    ]);
    expect(release).toHaveBeenCalledOnce();
  });

  it('rolls back job and outbox creation together', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(new Error('outbox unavailable'))
      .mockResolvedValueOnce({ rows: [] });
    const repository = new OrchestrationRepository({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query, release: vi.fn() }),
    } as never);

    await expect(
      repository.createJob({
        dataSourceId: '13000000-0000-4000-8000-000000000001',
        streamName: 'parcels',
        scheduledFor: '2026-07-24T12:00:00.000Z',
        maxAttempts: 5,
      }),
    ).rejects.toThrow('outbox unavailable');
    expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK;');
  });

  it('claims an available job and opens one attempt in the same transaction', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            orchestration_job_id: '15000000-0000-4000-8000-000000000001',
            source_acquisition_schedule_id: null,
            data_source_id: '13000000-0000-4000-8000-000000000001',
            stream_name: 'parcels',
            job_type: 'incremental',
            status: 'running',
            scheduled_for: '2026-07-24T12:00:00.000Z',
            window_start: null,
            window_end: null,
            available_at: '2026-07-24T12:00:00.000Z',
            attempt_count: 1,
            max_attempts: 5,
            lease_owner: 'worker-1',
            lease_expires_at: '2026-07-24T12:05:00.000Z',
            correlation_id: '16000000-0000-4000-8000-000000000001',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const repository = new OrchestrationRepository({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query, release: vi.fn() }),
    } as never);

    await expect(
      repository.claimJob({
        jobId: '15000000-0000-4000-8000-000000000001',
        workerId: 'worker-1',
        leaseDurationSeconds: 300,
      }),
    ).resolves.toMatchObject({ status: 'running', attemptCount: 1, leaseOwner: 'worker-1' });
    expect(String(query.mock.calls[1]?.[0])).toContain("status IN ('queued', 'retry_scheduled')");
    expect(String(query.mock.calls[2]?.[0])).toContain('INSERT INTO orchestration_job_attempts');
  });

  it('schedules a batch in one set-based database statement using the database clock', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new OrchestrationRepository({ query, connect: vi.fn() } as never);

    await expect(repository.scheduleDueJobs({ limit: 100 })).resolves.toEqual([]);

    expect(query).toHaveBeenCalledOnce();
    expect(String(query.mock.calls[0]?.[0])).toContain('WITH parameters AS MATERIALIZED');
    expect(String(query.mock.calls[0]?.[0])).toContain('inserted_outbox AS');
    expect(String(query.mock.calls[0]?.[0])).toContain('updated_schedules AS');
    expect(query.mock.calls[0]?.[1]).toEqual([null, 100]);
  });

  it('recovers expired attempts in one set-based database statement', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ recovered_count: 25 }] });
    const repository = new OrchestrationRepository({ query, connect: vi.fn() } as never);

    await expect(repository.recoverExpiredJobs({ limit: 25 })).resolves.toBe(25);

    expect(query).toHaveBeenCalledOnce();
    expect(String(query.mock.calls[0]?.[0])).toContain('updated_ingestion AS');
    expect(String(query.mock.calls[0]?.[0])).toContain('updated_attempts AS');
    expect(String(query.mock.calls[0]?.[0])).toContain('inserted_outbox AS');
    expect(query.mock.calls[0]?.[1]).toEqual([null, 25]);
  });

  it('replays a dead letter with a bounded attempt budget and audit ledger', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          requested_by: 'replay_operator',
          prior_attempt_count: 5,
          resulting_max_attempts: 7,
        },
      ],
    });
    const repository = new OrchestrationRepository({
      query,
      connect: vi.fn(),
    } as never);

    await expect(
      repository.replayDeadLetter({
        jobId: '15000000-0000-4000-8000-000000000001',
        reason: 'Provider incident has been resolved',
        additionalAttempts: 2,
        availableAt: '2026-07-24T12:00:00.000Z',
      }),
    ).resolves.toEqual({
      requestedBy: 'replay_operator',
      priorAttemptCount: 5,
      maxAttempts: 7,
    });

    expect(String(query.mock.calls[0]?.[0])).toContain('replay_orchestration_dead_letter');
    expect(query.mock.calls[0]?.[1]).toEqual([
      '15000000-0000-4000-8000-000000000001',
      2,
      'Provider incident has been resolved',
      '2026-07-24T12:00:00.000Z',
    ]);
  });

  it('requires a bounded replay reason before calling the authorized function', async () => {
    const repository = new OrchestrationRepository({} as never);
    await expect(
      repository.replayDeadLetter({
        jobId: '15000000-0000-4000-8000-000000000001',
        reason: 'too short',
        additionalAttempts: 1,
      }),
    ).rejects.toThrow('reason');
  });
});
