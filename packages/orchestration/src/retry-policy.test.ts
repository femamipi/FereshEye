import { describe, expect, it } from 'vitest';
import { calculateRetryDelayMs, parseRetryPolicy } from './retry-policy.js';

describe('orchestration retry policy', () => {
  it('calculates bounded exponential delays with deterministic jitter', () => {
    const policy = parseRetryPolicy({
      maxAttempts: 5,
      baseDelayMs: 30_000,
      maximumDelayMs: 120_000,
      jitterRatio: 0.2,
    });

    expect(calculateRetryDelayMs(policy, 1, () => 0.5)).toBe(30_000);
    expect(calculateRetryDelayMs(policy, 2, () => 0)).toBe(48_000);
    expect(calculateRetryDelayMs(policy, 4, () => 1)).toBe(144_000);
  });

  it('rejects unsafe policy ranges and invalid jitter sources', () => {
    expect(() =>
      parseRetryPolicy({
        maxAttempts: 0,
        baseDelayMs: 30_000,
        maximumDelayMs: 10_000,
        jitterRatio: 1,
      }),
    ).toThrow();
    const policy = parseRetryPolicy({});
    expect(() => calculateRetryDelayMs(policy, 0)).toThrow('positive integer');
    expect(() => calculateRetryDelayMs(policy, 1, () => 2)).toThrow('between 0 and 1');
  });
});
