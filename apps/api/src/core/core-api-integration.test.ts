import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp, type SecurityDependencies } from '../app.js';
import { normalizePermissions } from '../auth/permissions.js';
import type { CoreApiDependencies } from './routes.js';

const tenantId = '20000000-0000-4000-8000-000000000001';
const propertyId = '51000000-0000-4000-8000-000000000001';
const imageId = '90000000-0000-4000-8000-000000000001';

function security(): SecurityDependencies {
  return {
    userTokenVerifier: {
      verify: vi.fn(async (token) => ({
        actorType: 'user' as const,
        issuer: 'https://identity.eagleeye.test/',
        subject: token,
        claims: {},
      })),
    },
    identityRepository: {
      resolveUser: vi.fn(async (_issuer, subject) => {
        if (subject === 'unknown') {
          return null;
        }
        return {
          userId: '21000000-0000-4000-8000-000000000001',
          tenantId,
          email: `${subject}@example.test`,
          fullName: `${subject} user`,
          permissions:
            subject === 'viewer'
              ? normalizePermissions([{ properties: ['read'], deals: ['read'] }])
              : normalizePermissions([{ admin: true }]),
        };
      }),
    },
    serviceAccountRepository: { resolve: vi.fn(async () => null) },
    auditWriter: { write: vi.fn().mockResolvedValue(undefined) },
  };
}

function coreApi(): CoreApiDependencies {
  return {
    propertyService: {
      create: vi.fn(),
      get: vi.fn(async () => ({ propertyId })),
      update: vi.fn(),
      archive: vi.fn(),
    },
    propertyHistoryService: {
      getTimeline: vi.fn(async () => []),
    },
    ownerService: {
      search: vi.fn(async () => []),
      portfolio: vi.fn(async () => ({ items: [], nextCursor: null })),
    },
    listingService: {
      history: vi.fn(async () => ({ listings: [], priceHistory: [], statusHistory: [] })),
    },
    distressService: {
      get: vi.fn(async () => ({
        taxAssessments: [],
        taxBills: [],
        taxDelinquencies: [],
        auctions: [],
        foreclosures: [],
        vacancyIndicators: [],
      })),
    },
    legalService: {
      get: vi.fn(async () => ({
        legalEvents: [],
        codeViolations: [],
        probateCases: [],
        bankruptcyCases: [],
      })),
    },
    mediaService: {
      listImages: vi.fn(async () => []),
      getImage: vi.fn(),
      createImage: vi.fn(async () => ({
        imageId,
        propertyId,
        imageType: 'exterior',
        imageUri: 's3://bucket/image.jpg',
      })),
      updateImage: vi.fn(),
      deleteImage: vi.fn(),
      listDocuments: vi.fn(async () => []),
      getDocument: vi.fn(),
      createDocument: vi.fn(),
      updateDocument: vi.fn(),
      deleteDocument: vi.fn(),
    },
    valuationService: { list: vi.fn(async () => []) },
    underwritingService: {
      list: vi.fn(async () => []),
      get: vi.fn(),
      create: vi.fn(async () => ({ scenarioId: '70000000-0000-4000-8000-000000000001' })),
      update: vi.fn(),
      archive: vi.fn(),
    },
    riskService: {
      list: vi.fn(async () => []),
      get: vi.fn(),
      create: vi.fn(),
    },
    scoreService: { latest: vi.fn() },
    spatialService: {
      getContext: vi.fn(async () => ({
        propertyId,
        coordinate: null,
        neighborhoods: [],
        schools: [],
        crime: null,
        flood: null,
        hazards: [],
        environmentalRisks: [],
      })),
      listViewport: vi.fn(async () => ({ features: [], nextCursor: null })),
    },
    searchService: {
      search: vi.fn(async () => ({
        items: [],
        total: 0,
        totalRelation: 'eq' as const,
        nextCursor: null,
        tookMs: 3,
      })),
      clusters: vi.fn(async () => ({ clusters: [], tookMs: 2 })),
    },
    workflowService: {
      listAlertSubscriptions: vi.fn(async () => []),
      upsertAlertSubscription: vi.fn(),
      listAlerts: vi.fn(async () => []),
      updateAlert: vi.fn(async () => ({
        alertId: 'a0000000-0000-4000-8000-000000000001',
        status: 'read',
      })),
      listLeads: vi.fn(async () => []),
      updateLead: vi.fn(),
      createDeal: vi.fn(),
      listDeals: vi.fn(async () => []),
      transitionDeal: vi.fn(),
      listTasks: vi.fn(async () => []),
      createTask: vi.fn(),
      updateTask: vi.fn(),
      listReviews: vi.fn(async () => []),
      createReview: vi.fn(),
      decideReview: vi.fn(),
    },
    reportService: {
      summary: vi.fn(async () => ({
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
      })),
      opportunities: vi.fn(async () => ({ items: [], nextCursor: null })),
      deals: vi.fn(async () => ({ items: [], nextCursor: null })),
    },
  } as unknown as CoreApiDependencies;
}

describe('core API HTTP integration', () => {
  it('audits summaries and restricts bounded CSV exports to data exporters', async () => {
    const dependencies = security();
    const core = coreApi();
    await request(createApp({ security: dependencies, coreApi: core }))
      .get('/v1/reports/acquisition-summary')
      .set('Authorization', 'Bearer viewer')
      .expect(200);
    expect(core.reportService?.summary).toHaveBeenCalledWith(tenantId);

    await request(createApp({ security: dependencies, coreApi: core }))
      .get('/v1/exports/opportunities.csv?limit=1001')
      .set('Authorization', 'Bearer viewer')
      .expect(403);

    const response = await request(createApp({ security: dependencies, coreApi: core }))
      .get('/v1/exports/opportunities.csv?stateCode=LA&minScore=70&limit=250')
      .set('Authorization', 'Bearer analyst')
      .expect(200)
      .expect('content-type', /text\/csv/);
    expect(response.text).toContain('"lead_id","property_id"');
    expect(core.reportService?.opportunities).toHaveBeenCalledWith(tenantId, {
      stateCode: 'LA',
      minScore: 70,
      limit: 250,
    });
    expect(dependencies.auditWriter.write).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'data.opportunities.export',
        complianceRelevant: true,
      }),
    );
  });

  it('lists tenant alerts with bounded inputs and blocks viewer mutations', async () => {
    const core = coreApi();
    await request(createApp({ security: security(), coreApi: core }))
      .get('/v1/alerts?status=unread&limit=10')
      .set('Authorization', 'Bearer viewer')
      .expect(200, { data: [], meta: { limit: 10 } });
    expect(core.workflowService.listAlerts).toHaveBeenCalledWith(tenantId, 'unread', 10);

    await request(createApp({ security: security(), coreApi: core }))
      .patch('/v1/alerts/a0000000-0000-4000-8000-000000000001')
      .set('Authorization', 'Bearer viewer')
      .send({ status: 'read', expectedVersion: 1 })
      .expect(403);
    expect(core.workflowService.updateAlert).not.toHaveBeenCalled();
  });

  it('validates and audits alert acknowledgements for deal operators', async () => {
    const dependencies = security();
    const core = coreApi();
    await request(createApp({ security: dependencies, coreApi: core }))
      .patch('/v1/alerts/a0000000-0000-4000-8000-000000000001')
      .set('Authorization', 'Bearer analyst')
      .send({ status: 'read', expectedVersion: 1 })
      .expect(200);
    expect(core.workflowService.updateAlert).toHaveBeenCalledWith(
      'a0000000-0000-4000-8000-000000000001',
      { status: 'read', expectedVersion: 1 },
      expect.objectContaining({ tenantId, action: 'alert.update' }),
    );
  });

  it('requires authentication for the versioned API', async () => {
    await request(createApp({ security: security(), coreApi: coreApi() }))
      .get(`/v1/properties/${propertyId}`)
      .expect(401);
  });

  it('propagates tenant identity and bounded query values through history', async () => {
    const core = coreApi();
    const response = await request(createApp({ security: security(), coreApi: core }))
      .get(`/v1/properties/${propertyId}/history?limit=10`)
      .set('Authorization', 'Bearer viewer')
      .expect(200);

    expect(response.body).toEqual({ data: [], meta: { limit: 10 } });
    expect(core.propertyHistoryService.getTimeline).toHaveBeenCalledWith(tenantId, propertyId, 10);
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('validates and audits bounded spatial reads', async () => {
    const securityDependencies = security();
    const core = coreApi();
    const response = await request(createApp({ security: securityDependencies, coreApi: core }))
      .get(
        '/v1/map/properties?minLongitude=-91&minLatitude=30&maxLongitude=-90&maxLatitude=31&limit=25',
      )
      .set('Authorization', 'Bearer viewer')
      .expect(200);

    expect(response.body).toEqual({
      data: { type: 'FeatureCollection', features: [] },
      meta: { limit: 25, nextCursor: null },
    });
    expect(core.spatialService.listViewport).toHaveBeenCalledWith(
      tenantId,
      expect.objectContaining({ limit: 25, minLongitude: -91, maxLatitude: 31 }),
    );
    expect(securityDependencies.auditWriter.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'property.map.read' }),
    );
  });

  it('rejects oversized viewports before querying the spatial service', async () => {
    const core = coreApi();
    await request(createApp({ security: security(), coreApi: core }))
      .get('/v1/map/properties?minLongitude=-120&minLatitude=30&maxLongitude=-100&maxLatitude=31')
      .set('Authorization', 'Bearer viewer')
      .expect(400);

    expect(core.spatialService.listViewport).not.toHaveBeenCalled();
  });

  it('validates, audits, and forwards bounded property discovery filters', async () => {
    const securityDependencies = security();
    const core = coreApi();
    const response = await request(createApp({ security: securityDependencies, coreApi: core }))
      .get(
        '/v1/properties/search?stateCode=LA&propertyTypes=single_family,condo&minScore=70&limit=25',
      )
      .set('Authorization', 'Bearer viewer')
      .expect(200);

    expect(response.body).toEqual({
      data: [],
      meta: {
        total: 0,
        totalRelation: 'eq',
        limit: 25,
        nextCursor: null,
        tookMs: 3,
      },
    });
    expect(core.searchService?.search).toHaveBeenCalledWith(
      tenantId,
      expect.objectContaining({
        stateCode: 'LA',
        propertyTypes: ['single_family', 'condo'],
        minScore: 70,
        limit: 25,
      }),
    );
    expect(securityDependencies.auditWriter.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'property.search' }),
    );
  });

  it('rejects partial search bounds before invoking OpenSearch', async () => {
    const core = coreApi();
    await request(createApp({ security: security(), coreApi: core }))
      .get('/v1/properties/search?minLatitude=30')
      .set('Authorization', 'Bearer viewer')
      .expect(400);
    expect(core.searchService?.search).not.toHaveBeenCalled();
  });

  it('returns bounded map clusters without exposing raw property points', async () => {
    const core = coreApi();
    const response = await request(createApp({ security: security(), coreApi: core }))
      .get(
        '/v1/map/property-clusters?minLongitude=-92&minLatitude=30&maxLongitude=-91&maxLatitude=31&zoom=8',
      )
      .set('Authorization', 'Bearer viewer')
      .expect(200);

    expect(response.body).toEqual({ data: [], meta: { tookMs: 2 } });
    expect(core.searchService?.clusters).toHaveBeenCalledWith(
      tenantId,
      expect.objectContaining({ zoom: 8, minLongitude: -92 }),
    );
  });

  it('returns cursor metadata for owner portfolios', async () => {
    const core = coreApi();
    const ownerId = '60000000-0000-4000-8000-000000000001';
    const cursor = '30000000-0000-4000-8000-000000000001';
    const response = await request(createApp({ security: security(), coreApi: core }))
      .get(`/v1/owners/${ownerId}/properties?limit=10&cursor=${cursor}`)
      .set('Authorization', 'Bearer viewer')
      .expect(200);

    expect(response.body).toEqual({ data: [], meta: { limit: 10, nextCursor: null } });
    expect(core.ownerService.portfolio).toHaveBeenCalledWith(tenantId, ownerId, 10, cursor);
  });

  it('enforces write permissions before invoking a media service', async () => {
    const core = coreApi();
    await request(createApp({ security: security(), coreApi: core }))
      .post(`/v1/properties/${propertyId}/images`)
      .set('Authorization', 'Bearer viewer')
      .send({ imageType: 'exterior', imageUri: 's3://bucket/image.jpg' })
      .expect(403);

    expect(core.mediaService.createImage).not.toHaveBeenCalled();
  });

  it('rejects invalid metadata before mutation', async () => {
    const core = coreApi();
    const response = await request(createApp({ security: security(), coreApi: core }))
      .post(`/v1/properties/${propertyId}/images`)
      .set('Authorization', 'Bearer principal')
      .send({ imageType: 'exterior', imageUri: 's3://bucket/image.jpg', latitude: 30 })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(core.mediaService.createImage).not.toHaveBeenCalled();
  });

  it('returns a created envelope and passes transactional audit context', async () => {
    const securityDependencies = security();
    const core = coreApi();
    const response = await request(createApp({ security: securityDependencies, coreApi: core }))
      .post(`/v1/properties/${propertyId}/images`)
      .set('Authorization', 'Bearer principal')
      .set('x-request-id', 'core-api-create-image')
      .send({ imageType: 'exterior', imageUri: 's3://bucket/image.jpg' })
      .expect(201);

    expect(response.headers.location).toBe(`/v1/images/${imageId}`);
    expect(response.body.data).toMatchObject({ imageId, propertyId });
    expect(core.mediaService.createImage).toHaveBeenCalledWith(
      propertyId,
      expect.objectContaining({ imageType: 'exterior' }),
      expect.objectContaining({
        tenantId,
        userId: '21000000-0000-4000-8000-000000000001',
        requestId: 'core-api-create-image',
      }),
    );
    expect(securityDependencies.auditWriter.write).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'property.image.create',
        outcome: 'attempted',
      }),
    );
  });

  it('does not allow clients to inject underwriting result fields', async () => {
    const core = coreApi();
    await request(createApp({ security: security(), coreApi: core }))
      .post(`/v1/properties/${propertyId}/underwriting-scenarios`)
      .set('Authorization', 'Bearer principal')
      .send({ strategy: 'flip', purchasePrice: 100000, projectedRoi: 999 })
      .expect(201);

    expect(core.underwritingService.create).toHaveBeenCalledWith(
      propertyId,
      '21000000-0000-4000-8000-000000000001',
      expect.not.objectContaining({ projectedRoi: expect.anything() }),
      expect.anything(),
    );
  });
});
