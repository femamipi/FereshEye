import { describe, expect, it } from 'vitest';
import { SearchWorkerHealthServer } from './health.js';

describe('search worker health server', () => {
  it('can transition readiness without affecting liveness', async () => {
    const health = new SearchWorkerHealthServer();
    const port = await health.listen(0);
    health.setReady(false);
    await expect(
      fetch(`http://127.0.0.1:${port}/health/live`).then((result) => result.status),
    ).resolves.toBe(200);
    await expect(
      fetch(`http://127.0.0.1:${port}/health/ready`).then((result) => result.status),
    ).resolves.toBe(503);
    health.setReady(true);
    await expect(
      fetch(`http://127.0.0.1:${port}/health/ready`).then((result) => result.status),
    ).resolves.toBe(200);
    const metrics = await fetch(`http://127.0.0.1:${port}/metrics`);
    expect(metrics.headers.get('content-type')).toBe('text/plain; version=0.0.4');
    await expect(metrics.text()).resolves.toContain('eagleeye_worker_ready 1');
    await expect(health.close()).resolves.toBeUndefined();
  });
});
