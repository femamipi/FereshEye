import { describe, expect, it, vi } from 'vitest';
import { WorkerDependencySupervisor } from './dependency-supervisor.js';

describe('worker dependency supervisor', () => {
  it('marks readiness false and requests one fail-fast restart', () => {
    const readiness = { setReady: vi.fn() };
    const onFailure = vi.fn();
    const supervisor = new WorkerDependencySupervisor(readiness, onFailure);
    const error = new Error('broker closed');

    supervisor.fail('rabbitmq', error);
    supervisor.fail('database', new Error('pool closed'));

    expect(readiness.setReady).toHaveBeenCalledOnce();
    expect(readiness.setReady).toHaveBeenCalledWith(false);
    expect(onFailure).toHaveBeenCalledOnce();
    expect(onFailure).toHaveBeenCalledWith({ dependency: 'rabbitmq', error });
  });
});
