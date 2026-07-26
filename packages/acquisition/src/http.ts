import { assertJsonValue, type JsonValue } from './contracts.js';

export interface SecureHttpClientOptions {
  baseUrl: string;
  requestTimeoutMs: number;
  maxResponseBytes: number;
  rateLimitPerMinute: number;
  fetchImplementation?: typeof fetch;
  now?: () => number;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  rateGate?: SourceRateGate;
}

export interface SourceRateGate {
  wait(signal: AbortSignal): Promise<void>;
}

export interface JsonHttpResponse {
  data: JsonValue;
  headers: Headers;
  url: string;
}

export class SourceHttpError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'SourceHttpError';
  }
}

export class SecureHttpClient {
  private readonly baseUrl: URL;
  private readonly fetchImplementation: typeof fetch;
  private readonly rateGate: SourceRateGate;

  constructor(private readonly options: SecureHttpClientOptions) {
    this.baseUrl = parseApprovedBaseUrl(options.baseUrl);
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.rateGate =
      options.rateGate ??
      new MinimumIntervalRateLimiter({
        requestsPerMinute: options.rateLimitPerMinute,
        now: options.now,
        sleep: options.sleep,
      });
  }

  async getJson(
    pathOrUrl: string | URL,
    options: { headers?: HeadersInit; signal?: AbortSignal } = {},
  ): Promise<JsonHttpResponse> {
    const url = this.resolveUrl(pathOrUrl);
    const callerSignal = options.signal ?? new AbortController().signal;
    try {
      await this.rateGate.wait(callerSignal);
    } catch {
      throw new SourceHttpError('Source rate-limit wait was aborted', null, true);
    }

    const timeoutSignal = AbortSignal.timeout(this.options.requestTimeoutMs);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeoutSignal])
      : timeoutSignal;
    let response: Response;
    try {
      response = await this.fetchImplementation(url, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          accept: 'application/json',
          'user-agent': 'EagleEye-Acquisition/0.1',
          ...options.headers,
        },
        signal,
      });
    } catch (error) {
      if (signal.aborted) {
        throw new SourceHttpError('Source request was aborted or timed out', null, true);
      }
      throw new SourceHttpError(
        error instanceof Error
          ? `Source request failed: ${error.message}`
          : 'Source request failed',
        null,
        true,
      );
    }

    if (response.status >= 300 && response.status < 400) {
      throw new SourceHttpError('Source redirects are not permitted', response.status, false);
    }
    if (!response.ok) {
      throw new SourceHttpError(
        `Source returned HTTP ${response.status}`,
        response.status,
        response.status === 408 || response.status === 429 || response.status >= 500,
      );
    }

    let body: string;
    try {
      body = await readBoundedBody(response, this.options.maxResponseBytes);
    } catch (error) {
      if (error instanceof SourceHttpError) {
        throw error;
      }
      if (signal.aborted) {
        throw new SourceHttpError('Source response was aborted or timed out', null, true);
      }
      throw new SourceHttpError('Source response stream failed', response.status, true);
    }
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      throw new SourceHttpError('Source returned invalid JSON', response.status, false);
    }
    assertJsonValue(data, 'response');

    return {
      data,
      headers: response.headers,
      url: url.toString(),
    };
  }

  private resolveUrl(pathOrUrl: string | URL): URL {
    const url = new URL(pathOrUrl, this.baseUrl);
    if (url.protocol !== 'https:') {
      throw new SourceHttpError('Source requests must use HTTPS', null, false);
    }
    if (url.username || url.password) {
      throw new SourceHttpError('Source URLs cannot contain credentials', null, false);
    }
    if (url.origin !== this.baseUrl.origin) {
      throw new SourceHttpError('Source request escaped the approved origin', null, false);
    }
    return url;
  }
}

export function redactUrlSearchParameters(urlValue: string, parameterNames: string[]): string {
  const url = new URL(urlValue);
  for (const parameterName of parameterNames) {
    if (url.searchParams.has(parameterName)) {
      url.searchParams.set(parameterName, '[REDACTED]');
    }
  }
  return url.toString();
}

async function readBoundedBody(response: Response, maximumBytes: number): Promise<string> {
  const declaredLength = response.headers.get('content-length');
  if (declaredLength !== null && Number(declaredLength) > maximumBytes) {
    throw new SourceHttpError(
      'Source response exceeds the configured byte limit',
      response.status,
      false,
    );
  }
  if (!response.body) {
    return '';
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel();
        throw new SourceHttpError(
          'Source response exceeds the configured byte limit',
          response.status,
          false,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    throw new SourceHttpError('Source response is not valid UTF-8', response.status, false);
  }
}

function parseApprovedBaseUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new TypeError(
      'Approved acquisition base URL must use HTTPS without embedded credentials',
    );
  }
  return url;
}

interface RateLimiterOptions {
  requestsPerMinute: number;
  now?: () => number;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

class MinimumIntervalRateLimiter {
  private readonly intervalMs: number;
  private readonly now: () => number;
  private readonly sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  private nextAvailableAt = 0;
  private tail: Promise<void> = Promise.resolve();

  constructor(options: RateLimiterOptions) {
    if (
      !Number.isInteger(options.requestsPerMinute) ||
      options.requestsPerMinute < 1 ||
      options.requestsPerMinute > 6_000
    ) {
      throw new RangeError('requestsPerMinute must be an integer between 1 and 6000');
    }
    this.intervalMs = 60_000 / options.requestsPerMinute;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? abortableSleep;
  }

  async wait(signal: AbortSignal): Promise<void> {
    const scheduled = this.tail.then(async () => {
      if (signal.aborted) {
        throw signal.reason;
      }
      const delay = Math.max(0, this.nextAvailableAt - this.now());
      if (delay > 0) {
        await this.sleep(delay, signal);
      }
      this.nextAvailableAt = Math.max(this.nextAvailableAt, this.now()) + this.intervalMs;
    });
    this.tail = scheduled.catch(() => undefined);
    await scheduled;
  }
}

function abortableSleep(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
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
