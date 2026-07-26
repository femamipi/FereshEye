import { describe, expect, it } from 'vitest';
import { API_ERROR_CODES, type AuthenticatedActorResponse, type HealthResponse } from './index.js';

describe('shared contracts', () => {
  it('exports stable health response shape', () => {
    const response: HealthResponse = {
      status: 'ok',
      service: 'api',
      version: '0.1.0',
      timestamp: new Date('2026-07-24T00:00:00.000Z').toISOString(),
    };

    expect(response.status).toBe('ok');
  });

  it('exports common API error codes', () => {
    expect(API_ERROR_CODES.INTERNAL_ERROR).toBe('INTERNAL_ERROR');
    expect(API_ERROR_CODES.NOT_FOUND).toBe('NOT_FOUND');
  });

  it('defines a provider-neutral authenticated actor response', () => {
    const actor: AuthenticatedActorResponse = {
      actorType: 'service_account',
      tenantId: 'tenant-1',
      actorId: 'service-1',
      displayName: 'ingestion-worker',
      permissions: ['sources:manage'],
    };

    expect(actor.actorType).toBe('service_account');
  });
});
