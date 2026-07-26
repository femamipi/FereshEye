import { vi } from 'vitest';
import type { AuthenticatedActorResponse } from '@eagleeye/shared';
import type { InvestorApi } from '../api.js';
import type { SessionState } from '../auth.js';

export function fakeApi(overrides: Partial<InvestorApi> = {}): InvestorApi {
  const empty = { data: [], meta: { limit: 50 } };
  return {
    currentActor: vi.fn(),
    searchProperties: vi.fn<InvestorApi['searchProperties']>(async () => ({
      data: [],
      meta: {
        total: 0,
        totalRelation: 'eq' as const,
        limit: 50,
        nextCursor: null,
        tookMs: 1,
      },
    })),
    getProperty: vi.fn(),
    listAlerts: vi.fn(async () => empty),
    updateAlert: vi.fn(),
    listAlertSubscriptions: vi.fn(async () => empty),
    upsertAlertSubscription: vi.fn(),
    listLeads: vi.fn(async () => empty),
    updateLead: vi.fn(),
    createDeal: vi.fn(),
    listDeals: vi.fn(async () => empty),
    transitionDeal: vi.fn(),
    listTasks: vi.fn(async () => empty),
    createTask: vi.fn(),
    updateTask: vi.fn(),
    listReviews: vi.fn(async () => empty),
    decideReview: vi.fn(),
    getAcquisitionSummary: vi.fn(async () => ({
      data: {
        generatedAt: '2026-07-25T12:00:00.000Z',
        alerts: { total: 0, unread: 0, critical: 0 },
        leads: { total: 0, new: 0, qualified: 0, converted: 0, dismissed: 0 },
        deals: {
          total: 0,
          active: 0,
          acquired: 0,
          lost: 0,
          withdrawn: 0,
          activeTargetOfferTotal: 0,
          acquiredPriceTotal: 0,
        },
        tasks: { open: 0, blocked: 0, overdue: 0 },
        reviews: { open: 0, critical: 0 },
        conversionRate: null,
        winRate: null,
      },
    })),
    exportCsv: vi.fn(async () => new Blob()),
    ...overrides,
  };
}

export function authenticatedSession(
  actorOverrides: Partial<AuthenticatedActorResponse> = {},
): SessionState {
  return {
    status: 'authenticated',
    actor: {
      actorType: 'user',
      tenantId: '20000000-0000-4000-8000-000000000001',
      actorId: '21000000-0000-4000-8000-000000000001',
      displayName: 'Alex Morgan',
      permissions: ['properties:read', 'deals:read', 'deals:write', 'properties:review'],
      ...actorOverrides,
    },
    error: null,
    login: vi.fn(),
    logout: vi.fn(),
  };
}

export function anonymousSession(): SessionState {
  return {
    status: 'anonymous',
    actor: null,
    error: null,
    login: vi.fn(),
    logout: vi.fn(),
  };
}
