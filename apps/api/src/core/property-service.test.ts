import { describe, expect, it, vi } from 'vitest';
import type { AuditRecord } from '../auth/audit.js';
import type { CoreDatabaseClient, CoreQueryResult, TenantTransactionRunner } from './database.js';
import {
  createPropertySchema,
  PostgresPropertyService,
  updatePropertySchema,
} from './property-service.js';

const tenantId = '20000000-0000-4000-8000-000000000001';
const propertyId = '30000000-0000-4000-8000-000000000001';
const now = '2026-07-24T12:00:00.000Z';
const propertyRow = {
  property_id: propertyId,
  state_id: '11000000-0000-4000-8000-000000000001',
  county_id: '12000000-0000-4000-8000-000000000001',
  parcel_id: null,
  normalized_address: '100 Main St, Baton Rouge, LA 70801',
  street_number: '100',
  street_name: 'Main St',
  unit_number: null,
  city: 'Baton Rouge',
  state_code: 'LA' as const,
  postal_code: '70801',
  latitude: '30.4515000',
  longitude: '-91.1871000',
  property_type: 'single_family' as const,
  property_subtype: null,
  year_built: 1985,
  bedrooms: '3',
  bathrooms: '2',
  building_sqft: 1600,
  living_sqft: 1550,
  lot_sqft: 7000,
  current_owner_id: null,
  current_occupancy_status: 'vacant',
  current_lifecycle_stage: 'discovered',
  data_confidence_score: '0.8',
  record_status: 'active' as const,
  archived_at: null,
  first_seen_at: now,
  last_seen_at: now,
  created_at: now,
  updated_at: now,
};

const audit: AuditRecord = {
  tenantId,
  userId: '21000000-0000-4000-8000-000000000001',
  actorType: 'user',
  action: 'property.create',
  resourceType: 'property',
  requestId: 'request-1',
  complianceRelevant: false,
  outcome: 'succeeded',
  metadata: {},
};

function serviceHarness(rowCount = 1) {
  const query = vi.fn(async (): Promise<CoreQueryResult> => ({
    rows: rowCount === 0 ? [] : [propertyRow],
    rowCount,
  }));
  const client = { query, release: vi.fn() } as CoreDatabaseClient;
  const transactions: TenantTransactionRunner = {
    read: vi.fn(async (_tenant, work) => work(client)),
    mutate: vi.fn(async (_audit, work) => work(client)),
  };
  return { service: new PostgresPropertyService(transactions), query, transactions };
}

describe('property service', () => {
  it('validates supported states and rejects empty patches', () => {
    expect(() =>
      createPropertySchema.parse({
        stateId: propertyRow.state_id,
        countyId: propertyRow.county_id,
        normalizedAddress: propertyRow.normalized_address,
        stateCode: 'TX',
        propertyType: 'single_family',
      }),
    ).toThrow();
    expect(() => updatePropertySchema.parse({})).toThrow();
    expect(() =>
      createPropertySchema.parse({
        stateId: propertyRow.state_id,
        countyId: propertyRow.county_id,
        normalizedAddress: propertyRow.normalized_address,
        stateCode: 'LA',
        propertyType: 'single_family',
        latitude: 30,
      }),
    ).toThrow();
    expect(() => updatePropertySchema.parse({ longitude: -91 })).toThrow();
    expect(updatePropertySchema.parse({ stateCode: 'CA', city: 'New Orleans' })).toEqual({
      city: 'New Orleans',
    });
  });

  it('creates and maps a property without leaking database field names', async () => {
    const harness = serviceHarness();
    const property = await harness.service.create(
      {
        stateId: propertyRow.state_id,
        countyId: propertyRow.county_id,
        normalizedAddress: propertyRow.normalized_address,
        stateCode: 'LA',
        propertyType: 'single_family',
        latitude: 30.4515,
        longitude: -91.1871,
      },
      audit,
    );

    expect(property).toMatchObject({
      propertyId,
      stateCode: 'LA',
      latitude: 30.4515,
      dataConfidenceScore: 0.8,
      recordStatus: 'active',
    });
    expect(harness.query.mock.calls[0]?.[0]).toContain('INSERT INTO properties');
    expect(harness.query.mock.calls[0]?.[1]).toContain(tenantId);
  });

  it('reads under tenant context and soft archives instead of deleting', async () => {
    const harness = serviceHarness();
    await harness.service.get(tenantId, propertyId);
    await harness.service.archive(propertyId, { ...audit, resourceId: propertyId });

    expect(harness.transactions.read).toHaveBeenCalledWith(tenantId, expect.any(Function));
    expect(harness.query.mock.calls[1]?.[0]).toContain("record_status = 'archived'");
    expect(harness.query.mock.calls[1]?.[0]).not.toContain('DELETE FROM properties');
  });

  it('recomputes spatial columns after coordinate fields are updated', async () => {
    const harness = serviceHarness();
    await harness.service.update(
      propertyId,
      { latitude: 30.5, longitude: -91.2 },
      { ...audit, action: 'property.update', resourceId: propertyId },
    );

    expect(harness.query).toHaveBeenCalledTimes(2);
    expect(harness.query.mock.calls[1]?.[0]).toContain(
      'ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)',
    );
  });
});
