import { describe, expect, it, vi } from 'vitest';
import { SecureHttpClient, SourceHttpError } from './http.js';

function client(
  fetchImplementation: typeof fetch,
  overrides: Partial<ConstructorParameters<typeof SecureHttpClient>[0]> = {},
) {
  return new SecureHttpClient({
    baseUrl: 'https://data.example.gov/api/',
    requestTimeoutMs: 1_000,
    maxResponseBytes: 1_024,
    rateLimitPerMinute: 6_000,
    fetchImplementation,
    ...overrides,
  });
}

describe('secure source HTTP client', () => {
  it('loads bounded JSON from the exact approved origin', async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ records: [{ id: 1 }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const response = await client(fetchImplementation).getJson('parcels?limit=1');

    expect(response.data).toEqual({ records: [{ id: 1 }] });
    expect(fetchImplementation).toHaveBeenCalledWith(
      new URL('https://data.example.gov/api/parcels?limit=1'),
      expect.objectContaining({ method: 'GET', redirect: 'manual' }),
    );
  });

  it('rejects insecure URLs, embedded credentials, cross-origin requests, and redirects', async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 302, headers: { location: '/other' } }));
    const http = client(fetchImplementation);

    await expect(http.getJson('http://data.example.gov/api')).rejects.toThrow('HTTPS');
    await expect(http.getJson('https://user:pass@data.example.gov/api')).rejects.toThrow(
      'credentials',
    );
    await expect(http.getJson('https://attacker.example/api')).rejects.toThrow('approved origin');
    await expect(http.getJson('redirect')).rejects.toThrow('redirects');
  });

  it('rejects declared and streamed responses above the byte limit', async () => {
    const declared = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{"ok":true}', {
        status: 200,
        headers: { 'content-length': '2048' },
      }),
    );
    await expect(client(declared).getJson('large')).rejects.toThrow('byte limit');

    const streamed = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ value: 'x'.repeat(100) }), { status: 200 }));
    await expect(client(streamed, { maxResponseBytes: 32 }).getJson('streamed')).rejects.toThrow(
      'byte limit',
    );
  });

  it('classifies retryable HTTP failures without retrying', async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 429 }));

    const error = await client(fetchImplementation)
      .getJson('limited')
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SourceHttpError);
    expect(error).toMatchObject({ status: 429, retryable: true });
    expect(fetchImplementation).toHaveBeenCalledTimes(1);
  });

  it('serializes calls at the configured source rate', async () => {
    let now = 10_000;
    const sleeps: number[] = [];
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response('{"ok":true}', { status: 200 }));
    const http = client(fetchImplementation, {
      rateLimitPerMinute: 60,
      now: () => now,
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
        now += milliseconds;
      },
    });

    await http.getJson('first');
    await http.getJson('second');

    expect(sleeps).toEqual([1_000]);
  });

  it('starts the network timeout after rate-limit admission', async () => {
    const fetchImplementation = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    const http = client(fetchImplementation, {
      requestTimeoutMs: 20,
      rateGate: {
        wait: async () => {
          await new Promise((resolve) => setTimeout(resolve, 30));
        },
      },
    });

    await expect(http.getJson('delayed-admission')).resolves.toMatchObject({
      data: { ok: true },
    });
    expect(fetchImplementation).toHaveBeenCalledOnce();
  });
});
