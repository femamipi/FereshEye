import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

const BUCKETS_SECONDS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5] as const;

function escapeLabel(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('"', '\\"');
}

function labels(values: Record<string, string>): string {
  const entries = Object.entries(values)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}="${escapeLabel(value)}"`);
  return `{${entries.join(',')}}`;
}

export class ApiMetrics {
  private readonly startedAt = Date.now();
  private readonly requests = new Map<string, number>();
  private readonly durations = new Map<string, { buckets: number[]; count: number; sum: number }>();
  private activeRequests = 0;

  middleware(): RequestHandler {
    return (request: Request, response: Response, next: NextFunction) => {
      const started = process.hrtime.bigint();
      this.activeRequests += 1;
      response.once('finish', () => {
        this.activeRequests -= 1;
        const route = request.route?.path
          ? `${request.baseUrl}${String(request.route.path)}`
          : 'unmatched';
        const statusClass = `${Math.floor(response.statusCode / 100)}xx`;
        const key = JSON.stringify([request.method, route, statusClass]);
        this.requests.set(key, (this.requests.get(key) ?? 0) + 1);
        const duration = Number(process.hrtime.bigint() - started) / 1_000_000_000;
        const histogram = this.durations.get(key) ?? {
          buckets: BUCKETS_SECONDS.map(() => 0),
          count: 0,
          sum: 0,
        };
        histogram.count += 1;
        histogram.sum += duration;
        BUCKETS_SECONDS.forEach((bucket, index) => {
          if (duration <= bucket) histogram.buckets[index]! += 1;
        });
        this.durations.set(key, histogram);
      });
      next();
    };
  }

  render(): string {
    const lines = [
      '# HELP eagleeye_api_up Whether the API process is running.',
      '# TYPE eagleeye_api_up gauge',
      'eagleeye_api_up 1',
      '# HELP eagleeye_api_uptime_seconds API process uptime.',
      '# TYPE eagleeye_api_uptime_seconds gauge',
      `eagleeye_api_uptime_seconds ${Math.floor((Date.now() - this.startedAt) / 1000)}`,
      '# HELP eagleeye_api_active_requests Requests currently being processed.',
      '# TYPE eagleeye_api_active_requests gauge',
      `eagleeye_api_active_requests ${this.activeRequests}`,
      '# HELP eagleeye_api_http_requests_total Completed HTTP requests.',
      '# TYPE eagleeye_api_http_requests_total counter',
    ];

    for (const [key, count] of [...this.requests].sort()) {
      const [method, route, statusClass] = JSON.parse(key) as string[];
      const metricLabels = labels({ method: method!, route: route!, status_class: statusClass! });
      lines.push(`eagleeye_api_http_requests_total${metricLabels} ${count}`);
    }

    lines.push(
      '# HELP eagleeye_api_http_request_duration_seconds HTTP request duration.',
      '# TYPE eagleeye_api_http_request_duration_seconds histogram',
    );
    for (const [key, histogram] of [...this.durations].sort()) {
      const [method, route, statusClass] = JSON.parse(key) as string[];
      const baseLabels = { method: method!, route: route!, status_class: statusClass! };
      BUCKETS_SECONDS.forEach((bucket, index) => {
        lines.push(
          `eagleeye_api_http_request_duration_seconds_bucket${labels({
            ...baseLabels,
            le: String(bucket),
          })} ${histogram.buckets[index]}`,
        );
      });
      lines.push(
        `eagleeye_api_http_request_duration_seconds_bucket${labels({
          ...baseLabels,
          le: '+Inf',
        })} ${histogram.count}`,
        `eagleeye_api_http_request_duration_seconds_sum${labels(baseLabels)} ${histogram.sum}`,
        `eagleeye_api_http_request_duration_seconds_count${labels(baseLabels)} ${histogram.count}`,
      );
    }
    return `${lines.join('\n')}\n`;
  }
}

export type ReadinessCheck = () => Promise<Record<string, boolean>>;

export function metricsAuthorization(token: string | undefined): RequestHandler {
  return (request, response, next) => {
    const provided = request.header('authorization');
    const expected = token ? `Bearer ${token}` : undefined;
    const authorized =
      !expected ||
      (provided !== undefined &&
        Buffer.byteLength(provided) === Buffer.byteLength(expected) &&
        timingSafeEqual(Buffer.from(provided), Buffer.from(expected)));
    if (authorized) {
      next();
      return;
    }
    response.status(404).end();
  };
}
