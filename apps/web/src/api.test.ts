import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, HttpInvestorApi } from './api.js';

describe('investor API client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('adds the bearer token and bounds workflow collection requests', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(JSON.stringify({ data: [], meta: { limit: 50 } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetch);
    const api = new HttpInvestorApi('https://api.example.test', () => 'access-token');

    await api.listLeads('new');

    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe('https://api.example.test/v1/leads?limit=50&status=new');
    expect(init).toBeDefined();
    if (!init) throw new Error('Expected fetch request options');
    expect((init.headers as Headers).get('authorization')).toBe('Bearer access-token');
    expect(init.credentials).toBe('same-origin');
  });

  it('surfaces sanitized API errors and optimistic versions', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'CONFLICT',
              message: 'Lead version conflict',
              requestId: 'request-1',
            },
          }),
          { status: 409, headers: { 'content-type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetch);
    const api = new HttpInvestorApi('https://api.example.test', () => null);

    await expect(
      api.updateLead('a1000000-0000-4000-8000-000000000001', {
        status: 'qualified',
        expectedVersion: 7,
      }),
    ).rejects.toEqual(new ApiClientError(409, 'CONFLICT', 'Lead version conflict', 'request-1'));
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toMatchObject({
      status: 'qualified',
      expectedVersion: 7,
    });
  });

  it('requests bounded CSV exports with the bearer token and CSV accept type', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response('"lead_id"\r\n"a1"\r\n', { status: 200 }),
    );
    vi.stubGlobal('fetch', fetch);
    const api = new HttpInvestorApi('https://api.example.test', () => 'export-token');
    const query = new URLSearchParams({ stateCode: 'LA', limit: '1000' });

    const blob = await api.exportCsv('opportunities', query);

    expect(blob.size).toBeGreaterThan(0);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(
      'https://api.example.test/v1/exports/opportunities.csv?stateCode=LA&limit=1000',
    );
    expect((init?.headers as Headers).get('accept')).toBe('text/csv');
    expect((init?.headers as Headers).get('authorization')).toBe('Bearer export-token');
  });
});
