import { z } from 'zod';
import type { PropertyResource, PropertyType } from '@eagleeye/shared';
import type { AuditRecord } from '../auth/audit.js';
import { notFound } from '../errors.js';
import type { CoreDatabaseClient, TenantTransactionRunner } from './database.js';

const propertyTypes = [
  'single_family',
  'condo',
  'townhome',
  'duplex',
  'triplex',
  'fourplex',
  'manufactured',
  'other',
] as const satisfies readonly PropertyType[];

const optionalText = z.string().trim().min(1).max(255).nullable().optional();
const optionalNonNegative = z.number().nonnegative().nullable().optional();

const propertyFields = {
  stateId: z.string().uuid(),
  countyId: z.string().uuid(),
  parcelId: z.string().uuid().nullable().optional(),
  normalizedAddress: z.string().trim().min(1).max(500),
  streetNumber: optionalText,
  streetName: optionalText,
  unitNumber: optionalText,
  city: optionalText,
  stateCode: z.enum(['LA', 'CA']),
  postalCode: z.string().trim().min(1).max(20).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  propertyType: z.enum(propertyTypes),
  propertySubtype: optionalText,
  yearBuilt: z.number().int().min(1600).max(2200).nullable().optional(),
  bedrooms: optionalNonNegative,
  bathrooms: optionalNonNegative,
  buildingSqft: z.number().int().nonnegative().nullable().optional(),
  livingSqft: z.number().int().nonnegative().nullable().optional(),
  lotSqft: z.number().int().nonnegative().nullable().optional(),
  currentOccupancyStatus: optionalText,
};

function hasCoordinatePair(value: {
  latitude?: number | null;
  longitude?: number | null;
}): boolean {
  return (
    (value.latitude === undefined && value.longitude === undefined) ||
    (value.latitude === null && value.longitude === null) ||
    (typeof value.latitude === 'number' && typeof value.longitude === 'number')
  );
}

export const createPropertySchema = z
  .object(propertyFields)
  .refine(hasCoordinatePair, { message: 'Latitude and longitude must be provided together' });

const {
  stateId: _stateId,
  countyId: _countyId,
  stateCode: _stateCode,
  ...mutablePropertyFields
} = propertyFields;
void _stateId;
void _countyId;
void _stateCode;

export const updatePropertySchema = z
  .object(mutablePropertyFields)
  .partial()
  .refine(hasCoordinatePair, { message: 'Latitude and longitude must be provided together' })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export type CreatePropertyInput = z.infer<typeof createPropertySchema>;
export type UpdatePropertyInput = z.infer<typeof updatePropertySchema>;

interface PropertyRow {
  property_id: string;
  state_id: string;
  county_id: string;
  parcel_id: string | null;
  normalized_address: string;
  street_number: string | null;
  street_name: string | null;
  unit_number: string | null;
  city: string | null;
  state_code: 'LA' | 'CA';
  postal_code: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
  property_type: PropertyType;
  property_subtype: string | null;
  year_built: number | null;
  bedrooms: string | number | null;
  bathrooms: string | number | null;
  building_sqft: number | null;
  living_sqft: number | null;
  lot_sqft: number | null;
  current_owner_id: string | null;
  current_occupancy_status: string | null;
  current_lifecycle_stage: string;
  data_confidence_score: string | number;
  record_status: 'active' | 'archived';
  archived_at: Date | string | null;
  first_seen_at: Date | string;
  last_seen_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

const propertyProjection = `
  property_id, state_id, county_id, parcel_id, normalized_address,
  street_number, street_name, unit_number, city, state_code, postal_code,
  latitude, longitude, property_type, property_subtype, year_built,
  bedrooms, bathrooms, building_sqft, living_sqft, lot_sqft,
  current_owner_id, current_occupancy_status, current_lifecycle_stage,
  data_confidence_score, record_status, archived_at,
  first_seen_at, last_seen_at, created_at, updated_at
`;

function nullableNumber(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toProperty(row: PropertyRow): PropertyResource {
  return {
    propertyId: row.property_id,
    stateId: row.state_id,
    countyId: row.county_id,
    parcelId: row.parcel_id,
    normalizedAddress: row.normalized_address,
    streetNumber: row.street_number,
    streetName: row.street_name,
    unitNumber: row.unit_number,
    city: row.city,
    stateCode: row.state_code,
    postalCode: row.postal_code,
    latitude: nullableNumber(row.latitude),
    longitude: nullableNumber(row.longitude),
    propertyType: row.property_type,
    propertySubtype: row.property_subtype,
    yearBuilt: row.year_built,
    bedrooms: nullableNumber(row.bedrooms),
    bathrooms: nullableNumber(row.bathrooms),
    buildingSqft: row.building_sqft,
    livingSqft: row.living_sqft,
    lotSqft: row.lot_sqft,
    currentOwnerId: row.current_owner_id,
    currentOccupancyStatus: row.current_occupancy_status,
    currentLifecycleStage: row.current_lifecycle_stage,
    dataConfidenceScore: Number(row.data_confidence_score),
    recordStatus: row.record_status,
    archivedAt: row.archived_at === null ? null : iso(row.archived_at),
    firstSeenAt: iso(row.first_seen_at),
    lastSeenAt: iso(row.last_seen_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

const updateColumns: Record<keyof UpdatePropertyInput, string> = {
  parcelId: 'parcel_id',
  normalizedAddress: 'normalized_address',
  streetNumber: 'street_number',
  streetName: 'street_name',
  unitNumber: 'unit_number',
  city: 'city',
  postalCode: 'postal_code',
  latitude: 'latitude',
  longitude: 'longitude',
  propertyType: 'property_type',
  propertySubtype: 'property_subtype',
  yearBuilt: 'year_built',
  bedrooms: 'bedrooms',
  bathrooms: 'bathrooms',
  buildingSqft: 'building_sqft',
  livingSqft: 'living_sqft',
  lotSqft: 'lot_sqft',
  currentOccupancyStatus: 'current_occupancy_status',
};

export interface PropertyService {
  create(input: CreatePropertyInput, audit: AuditRecord): Promise<PropertyResource>;
  get(tenantId: string, propertyId: string): Promise<PropertyResource>;
  update(
    propertyId: string,
    input: UpdatePropertyInput,
    audit: AuditRecord,
  ): Promise<PropertyResource>;
  archive(propertyId: string, audit: AuditRecord): Promise<void>;
}

export class PostgresPropertyService implements PropertyService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async create(input: CreatePropertyInput, audit: AuditRecord): Promise<PropertyResource> {
    return this.transactions.mutate(
      audit,
      async (client) => {
        const result = await client.query<PropertyRow>(
          `INSERT INTO properties (
           state_id, county_id, parcel_id, normalized_address,
           street_number, street_name, unit_number, city, state_code, postal_code,
           latitude, longitude, geog, geom, property_type, property_subtype,
           year_built, bedrooms, bathrooms, building_sqft, living_sqft, lot_sqft,
           current_occupancy_status, steward_tenant_id
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
           $11, $12,
           CASE WHEN $11::numeric IS NULL OR $12::numeric IS NULL THEN NULL
             ELSE ST_SetSRID(ST_MakePoint($12, $11), 4326)::geography END,
           CASE WHEN $11::numeric IS NULL OR $12::numeric IS NULL THEN NULL
             ELSE ST_SetSRID(ST_MakePoint($12, $11), 4326) END,
           $13, $14, $15, $16, $17, $18, $19, $20, $21, $22
         )
         RETURNING ${propertyProjection};`,
          [
            input.stateId,
            input.countyId,
            input.parcelId ?? null,
            input.normalizedAddress,
            input.streetNumber ?? null,
            input.streetName ?? null,
            input.unitNumber ?? null,
            input.city ?? null,
            input.stateCode,
            input.postalCode ?? null,
            input.latitude ?? null,
            input.longitude ?? null,
            input.propertyType,
            input.propertySubtype ?? null,
            input.yearBuilt ?? null,
            input.bedrooms ?? null,
            input.bathrooms ?? null,
            input.buildingSqft ?? null,
            input.livingSqft ?? null,
            input.lotSqft ?? null,
            input.currentOccupancyStatus ?? null,
            audit.tenantId,
          ],
        );
        return toProperty(result.rows[0]!);
      },
      (property) => property.propertyId,
    );
  }

  public async get(tenantId: string, propertyId: string): Promise<PropertyResource> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<PropertyRow>(
        `SELECT ${propertyProjection} FROM properties WHERE property_id = $1;`,
        [propertyId],
      );
      const row = result.rows[0];
      if (!row) {
        throw notFound('Property not found');
      }
      return toProperty(row);
    });
  }

  public async update(
    propertyId: string,
    input: UpdatePropertyInput,
    audit: AuditRecord,
  ): Promise<PropertyResource> {
    return this.transactions.mutate(audit, async (client) => {
      const entries = Object.entries(input) as Array<[keyof UpdatePropertyInput, unknown]>;
      const values = entries.map(([, value]) => value);
      const assignments = entries.map(
        ([field], index) => `${updateColumns[field]} = $${index + 2}`,
      );
      assignments.push('last_seen_at = now()', 'updated_at = now()');

      const result = await client.query<PropertyRow>(
        `UPDATE properties
         SET ${assignments.join(', ')}
         WHERE property_id = $1
         RETURNING ${propertyProjection};`,
        [propertyId, ...values],
      );
      const row = result.rows[0];
      if (!row) {
        throw notFound('Property not found');
      }
      if ('latitude' in input || 'longitude' in input) {
        await client.query(
          `UPDATE properties
           SET geog = CASE WHEN latitude IS NULL OR longitude IS NULL THEN NULL
                 ELSE ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography END,
               geom = CASE WHEN latitude IS NULL OR longitude IS NULL THEN NULL
                 ELSE ST_SetSRID(ST_MakePoint(longitude, latitude), 4326) END
           WHERE property_id = $1;`,
          [propertyId],
        );
      }
      return toProperty(row);
    });
  }

  public async archive(propertyId: string, audit: AuditRecord): Promise<void> {
    await this.transactions.mutate(audit, async (client: CoreDatabaseClient) => {
      const result = await client.query(
        `UPDATE properties
         SET record_status = 'archived', archived_at = now(), updated_at = now()
         WHERE property_id = $1 AND record_status = 'active';`,
        [propertyId],
      );
      if (result.rowCount === 0) {
        throw notFound('Active property not found');
      }
    });
  }
}
