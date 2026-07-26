import { z } from 'zod';

const retryPolicySchema = z
  .object({
    maxAttempts: z.number().int().min(1).max(20).default(5),
    baseDelayMs: z.number().int().min(1_000).max(3_600_000).default(30_000),
    maximumDelayMs: z.number().int().min(1_000).max(86_400_000).default(3_600_000),
    jitterRatio: z.number().min(0).max(0.5).default(0.2),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.maximumDelayMs < value.baseDelayMs) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maximumDelayMs'],
        message: 'maximumDelayMs must be greater than or equal to baseDelayMs',
      });
    }
  });

export type RetryPolicy = z.output<typeof retryPolicySchema>;
export type RetryPolicyInput = z.input<typeof retryPolicySchema>;

export function parseRetryPolicy(input: RetryPolicyInput): RetryPolicy {
  return retryPolicySchema.parse(input);
}

export function calculateRetryDelayMs(
  policy: RetryPolicy,
  failedAttempt: number,
  random: () => number = Math.random,
): number {
  if (!Number.isInteger(failedAttempt) || failedAttempt < 1) {
    throw new RangeError('failedAttempt must be a positive integer');
  }

  const randomValue = random();
  if (!Number.isFinite(randomValue) || randomValue < 0 || randomValue > 1) {
    throw new RangeError('Retry jitter source must return a number between 0 and 1');
  }

  const exponentialDelay = Math.min(
    policy.maximumDelayMs,
    policy.baseDelayMs * 2 ** (failedAttempt - 1),
  );
  const jitterMultiplier = 1 + (randomValue * 2 - 1) * policy.jitterRatio;
  return Math.max(1_000, Math.round(exponentialDelay * jitterMultiplier));
}
