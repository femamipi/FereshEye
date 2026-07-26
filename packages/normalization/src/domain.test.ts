import { describe, expect, it } from 'vitest';
import {
  mapRawPropertyRecord,
  normalizeAddress,
  normalizeOwner,
  normalizeParcelNumber,
  parcelResolutionKey,
  resolvePropertyMatch,
  type NormalizationProfile,
  type NormalizedPropertyRecord,
} from './index.js';

const profile: NormalizationProfile = {
  profileId: '10000000-0000-4000-8000-000000000001',
  dataSourceId: '20000000-0000-4000-8000-000000000001',
  version: 1,
  recordType: 'property',
  fieldMappings: {},
  autoMatchThreshold: 0.92,
  reviewThreshold: 0.75,
};

describe('address normalization', () => {
  it('canonicalizes suffixes, directions, units, city, and ZIP+4', () => {
    expect(
      normalizeAddress({
        raw: '123 North St. Charles Avenue Apt 4-B',
        city: 'New Orléans',
        stateCode: 'LA',
        postalCode: '70130-1234',
      }),
    ).toEqual({
      raw: '123 North St. Charles Avenue Apt 4-B',
      normalized: '123 N ST CHARLES AVE UNIT 4-B NEW ORLEANS LA 70130',
      streetNumber: '123',
      streetDirection: 'N',
      streetName: 'ST CHARLES',
      streetSuffix: 'AVE',
      unitNumber: '4-B',
      city: 'NEW ORLEANS',
      stateCode: 'LA',
      postalCode: '70130',
      plus4: '1234',
    });
  });
});

describe('parcel normalization', () => {
  it('creates a county-scoped stable key', () => {
    expect(normalizeParcelNumber(' 12-34.005 A ')).toBe('1234005A');
    expect(parcelResolutionKey('06037', '12-34.005 A')).toBe('06037:1234005A');
  });

  it('rejects weak or cross-jurisdiction keys', () => {
    expect(() => normalizeParcelNumber('1')).toThrow(RangeError);
    expect(() => parcelResolutionKey('6037', '123')).toThrow(TypeError);
  });
});

describe('owner normalization', () => {
  it.each([
    ['Acme Holdings, LLC', 'company'],
    ['Smith Family Revocable Trust', 'trust'],
    ['Estate of Jane Doe', 'estate'],
    ['First Federal Bank', 'bank'],
    ['City of Los Angeles', 'government'],
    ['Hope Foundation', 'nonprofit'],
    ['Jane Doe', 'individual'],
  ] as const)('classifies %s as %s', (name, ownerType) => {
    expect(normalizeOwner(name).ownerType).toBe(ownerType);
  });
});

describe('source mapping', () => {
  it('maps common aliases and nested profile paths into a strict record', () => {
    const normalized = mapRawPropertyRecord(
      {
        rawRecordId: '30000000-0000-4000-8000-000000000001',
        rawRecordIngestedAt: '2026-07-24T12:00:00.000Z',
        dataSourceId: profile.dataSourceId,
        ingestionJobId: '40000000-0000-4000-8000-000000000001',
        sourceRecordKey: 'parcel-1',
        sourceRecordHash: 'a'.repeat(64),
        recordType: 'property',
        observedAt: '2026-07-24T11:00:00.000Z',
        payload: {
          location: { site: '44 Main Street' },
          city: 'Baton Rouge',
          state: 'la',
          county_fips: 22033,
          parcel_number: '01-23-45',
          owner_name: 'Example Homes LLC',
          year_built: '1985',
          living_area: '1,450',
          beds: 3,
          baths: 2,
        },
      },
      {
        ...profile,
        fieldMappings: { address: ['location.site'] },
      },
    );

    expect(normalized).toMatchObject({
      countyFips: '22033',
      apn: '012345',
      propertyType: 'other',
      yearBuilt: 1985,
      buildingSqft: 1450,
      bedrooms: 3,
      bathrooms: 2,
      owner: { normalizedName: 'EXAMPLE HOMES LLC', ownerType: 'company' },
      address: { normalized: '44 MAIN ST BATON ROUGE LA' },
    });
  });

  it('fails closed when jurisdiction or address is absent', () => {
    expect(() =>
      mapRawPropertyRecord(
        {
          rawRecordId: '30000000-0000-4000-8000-000000000001',
          rawRecordIngestedAt: '2026-07-24T12:00:00.000Z',
          dataSourceId: profile.dataSourceId,
          ingestionJobId: '40000000-0000-4000-8000-000000000001',
          sourceRecordKey: null,
          sourceRecordHash: 'a'.repeat(64),
          recordType: 'property',
          observedAt: '2026-07-24T11:00:00.000Z',
          payload: { county_fips: '22033' },
        },
        profile,
      ),
    ).toThrow();
  });
});

describe('property resolution', () => {
  const record = mapRawPropertyRecord(
    {
      rawRecordId: '30000000-0000-4000-8000-000000000001',
      rawRecordIngestedAt: '2026-07-24T12:00:00.000Z',
      dataSourceId: profile.dataSourceId,
      ingestionJobId: '40000000-0000-4000-8000-000000000001',
      sourceRecordKey: 'parcel-1',
      sourceRecordHash: 'a'.repeat(64),
      recordType: 'property',
      observedAt: '2026-07-24T11:00:00.000Z',
      payload: {
        address: '123 Main Street',
        city: 'Los Angeles',
        state: 'CA',
        zip: '90001',
        county_fips: '06037',
        apn: '123-456-789',
      },
    },
    profile,
  );

  it('prioritizes exact county and parcel matches', () => {
    expect(
      resolvePropertyMatch(record, [candidate(record, { apn: record.apn })], profile),
    ).toMatchObject({ decision: 'matched', method: 'parcel_exact', score: 1 });
  });

  it('does not match identical parcel values across counties', () => {
    expect(
      resolvePropertyMatch(
        record,
        [candidate(record, { countyFips: '06059', apn: record.apn })],
        profile,
      ),
    ).toMatchObject({ decision: 'new', propertyId: null });
  });

  it('routes close or competing candidates to review', () => {
    const candidates = [
      candidate(record, { propertyId: '50000000-0000-4000-8000-000000000001', apn: null }),
      candidate(record, { propertyId: '50000000-0000-4000-8000-000000000002', apn: null }),
    ];
    expect(resolvePropertyMatch(record, candidates, profile)).toMatchObject({
      decision: 'review',
      method: 'weighted',
    });
  });
});

function candidate(
  record: NormalizedPropertyRecord,
  overrides: Partial<{
    propertyId: string;
    countyFips: string;
    apn: string | null;
    normalizedAddress: string;
  }> = {},
) {
  return {
    propertyId: overrides.propertyId ?? '50000000-0000-4000-8000-000000000001',
    countyFips: overrides.countyFips ?? record.countyFips,
    apn: overrides.apn === undefined ? record.apn : overrides.apn,
    normalizedAddress: overrides.normalizedAddress ?? record.address.normalized,
    streetNumber: record.address.streetNumber,
    postalCode: record.address.postalCode,
  };
}
