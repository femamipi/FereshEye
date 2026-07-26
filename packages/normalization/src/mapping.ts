import type {
  NormalizationProfile,
  NormalizedPropertyRecord,
  RawRecordForNormalization,
  SupportedState,
} from './contracts.js';
import { normalizedPropertyRecordSchema, supportedStateSchema } from './contracts.js';
import { normalizeAddress } from './address.js';
import { normalizeOwner } from './owner.js';
import { normalizeParcelNumber } from './parcel.js';
import { nullableNumber, nullableString } from './text.js';

const defaultMappings: Record<string, string[]> = {
  countyFips: ['county_fips', 'countyFips', 'fips', 'FIPS'],
  address: ['site_address', 'address', 'property_address', 'ADDRESS'],
  city: ['city', 'property_city', 'CITY'],
  stateCode: ['state', 'state_code', 'stateCode', 'STATE'],
  postalCode: ['zip', 'zipcode', 'postal_code', 'postalCode', 'ZIP'],
  unitNumber: ['unit', 'unit_number', 'unitNumber'],
  apn: ['apn', 'parcel_number', 'parcelNumber', 'assessor_parcel_number'],
  propertyType: ['property_type', 'propertyType', 'land_use'],
  ownerName: ['owner_name', 'ownerName', 'taxpayer_name'],
  ownerAddress: ['owner_address', 'mailing_address', 'ownerAddress'],
  ownerCity: ['owner_city', 'mailing_city'],
  ownerState: ['owner_state', 'mailing_state'],
  ownerPostalCode: ['owner_zip', 'mailing_zip'],
  yearBuilt: ['year_built', 'yearBuilt'],
  bedrooms: ['bedrooms', 'beds'],
  bathrooms: ['bathrooms', 'baths'],
  buildingSqft: ['building_sqft', 'buildingSqft', 'living_area'],
  lotSqft: ['lot_sqft', 'lotSqft', 'lot_area'],
};

export function mapRawPropertyRecord(
  raw: RawRecordForNormalization,
  profile: NormalizationProfile,
): NormalizedPropertyRecord {
  if (!isObject(raw.payload)) {
    throw new TypeError('Raw property payload must be a JSON object');
  }
  const payload = raw.payload;
  const get = (field: string): unknown =>
    readFirst(payload, [
      ...(profile.fieldMappings[field] ?? []),
      ...(defaultMappings[field] ?? []),
    ]);
  const stateCode = supportedStateSchema.parse(nullableString(get('stateCode'))?.toUpperCase());
  const addressRaw = requiredString(get('address'), 'address');
  const city = nullableString(get('city'));
  const postalCode = nullableString(get('postalCode'));
  const unitNumber = nullableString(get('unitNumber'));
  const address = normalizeAddress({ raw: addressRaw, city, stateCode, postalCode, unitNumber });
  const ownerName = nullableString(get('ownerName'));
  const ownerAddressRaw = nullableString(get('ownerAddress'));
  const ownerStateValue = nullableString(get('ownerState'))?.toUpperCase();
  const ownerState =
    ownerStateValue === 'LA' || ownerStateValue === 'CA' ? ownerStateValue : stateCode;
  const ownerAddress = ownerAddressRaw
    ? normalizeAddress({
        raw: ownerAddressRaw,
        city: nullableString(get('ownerCity')),
        stateCode: ownerState as SupportedState,
        postalCode: nullableString(get('ownerPostalCode')),
      })
    : null;
  const apn = nullableString(get('apn'));
  const propertyType = normalizePropertyType(nullableString(get('propertyType')));
  const yearBuilt = nullableNumber(get('yearBuilt'));
  const buildingSqft = nullableNumber(get('buildingSqft'));
  const lotSqft = nullableNumber(get('lotSqft'));

  return normalizedPropertyRecordSchema.parse({
    rawRecordId: raw.rawRecordId,
    rawRecordIngestedAt: raw.rawRecordIngestedAt,
    dataSourceId: raw.dataSourceId,
    ingestionJobId: raw.ingestionJobId,
    sourceRecordKey: raw.sourceRecordKey,
    sourceRecordHash: raw.sourceRecordHash,
    recordType: raw.recordType,
    profileId: profile.profileId,
    profileVersion: profile.version,
    countyFips: requiredString(get('countyFips'), 'countyFips').padStart(5, '0'),
    address,
    apn: apn ? normalizeParcelNumber(apn) : null,
    propertyType,
    owner: ownerName ? normalizeOwner(ownerName, ownerAddress) : null,
    yearBuilt: yearBuilt === null ? null : Math.trunc(yearBuilt),
    bedrooms: nullableNumber(get('bedrooms')),
    bathrooms: nullableNumber(get('bathrooms')),
    buildingSqft: buildingSqft === null ? null : Math.trunc(buildingSqft),
    lotSqft: lotSqft === null ? null : Math.trunc(lotSqft),
    observedAt: raw.observedAt,
    confidence: 0.8,
  });
}

function readFirst(payload: Record<string, unknown>, paths: string[]): unknown {
  for (const path of paths) {
    let value: unknown = payload;
    for (const segment of path.split('.')) {
      value = isObject(value) ? value[segment] : undefined;
    }
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return undefined;
}

function requiredString(value: unknown, field: string): string {
  const parsed = nullableString(value);
  if (!parsed) {
    throw new TypeError(`Mapped field ${field} is required`);
  }
  return parsed;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePropertyType(value: string | null): NormalizedPropertyRecord['propertyType'] {
  const normalized = value?.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_') ?? '';
  const aliases: Record<string, NormalizedPropertyRecord['propertyType']> = {
    sfr: 'single_family',
    single_family_residential: 'single_family',
    single_family: 'single_family',
    condominium: 'condo',
    condo: 'condo',
    townhome: 'townhome',
    townhouse: 'townhome',
    duplex: 'duplex',
    triplex: 'triplex',
    fourplex: 'fourplex',
    manufactured: 'manufactured',
    mobile_home: 'manufactured',
  };
  return aliases[normalized] ?? 'other';
}
