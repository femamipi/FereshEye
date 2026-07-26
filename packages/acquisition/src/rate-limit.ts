import type { Pool } from 'pg';
import type { SourceRateGate } from './http.js';

export interface SourceRateLimitCoordinator {
  forSource(dataSourceId: string, requestsPerMinute: number): SourceRateGate;
}

interface RateLimitRow {
  wait_ms: number | string;
}

export class PostgresSourceRateLimitCoordinator implements SourceRateLimitCoordinator {
  constructor(
    private readonly database: Pick<Pool, 'query'>,
    private readonly sleep: (
      milliseconds: number,
      signal: AbortSignal,
    ) => Promise<void> = abortableSleep,
  ) {}

  forSource(dataSourceId: string, requestsPerMinute: number): SourceRateGate {
    if (
      !Number.isInteger(requestsPerMinute) ||
      requestsPerMinute < 1 ||
      requestsPerMinute > 6_000
    ) {
      throw new RangeError('requestsPerMinute must be an integer between 1 and 6000');
    }
    return {
      wait: async (signal) => {
        if (signal.aborted) {
          throw signal.reason;
        }
        const result = await this.database.query<RateLimitRow>(
          `SELECT reserve_source_acquisition_rate_slot($1) AS wait_ms;`,
          [dataSourceId],
        );
        const waitMilliseconds = Number(result.rows[0]?.wait_ms ?? 0);
        if (!Number.isFinite(waitMilliseconds) || waitMilliseconds < 0) {
          throw new Error('Source rate-limit coordinator returned an invalid wait duration');
        }
        if (signal.aborted) {
          throw signal.reason;
        }
        if (waitMilliseconds > 0) {
          await this.sleep(waitMilliseconds, signal);
        }
      },
    };
  }
}

function abortableSleep(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timeout);
      reject(signal.reason);
    };
    const timeout = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, milliseconds);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
