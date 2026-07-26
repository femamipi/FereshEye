import { z } from 'zod';

export const supportedStateSchema = z.enum(['LA', 'CA']);
export type SupportedState = z.infer<typeof supportedStateSchema>;

const nullableText = z.string().trim().min(1).max(500).nullable();
const nullableNumber = z.number().finite().nonnegative().nullable();

export const normalizedAddressSchema = z.object({
  raw: z.string().trim().min(1).max(1_000),
  normalized: z.string().min(1).max(1_000),
  streetNumber: nullableText,
  streetDirection: nullableText,
  streetName: nullableText,
  streetSuffix: nullableText,
  unitNumber: nullableText,
  city: nullableText,
  stateCode: supportedStateSchema,
  postalCode: z
    .string()
    .regex(/^\d{5}$/)
    .nullable(),
  plus4: z
    .string()
    .regex(/^\d{4}$/)
    .nullable(),
});
export type NormalizedAddress = z.infer<typeof normalizedAddressSchema>;

export const normalizedOwnerSchema = z.object({
  rawName: z.string().trim().min(1).max(500),
  normalizedName: z.string().min(1).max(500),
  displayName: z.string().min(1).max(500),
  ownerType: z.enum([
    'individual',
    'company',
    'trust',
    'estate',
    'government',
    'bank',
    'nonprofit',
    'unknown',
  ]),
  isCorporate: z.boolean(),
  isTrust: z.boolean(),
  isEstate: z.boolean(),
  mailingAddress: normalizedAddressSchema.nullable(),
});
export type NormalizedOwner = z.infer<typeof normalizedOwnerSchema>;

export const normalizedPropertyRecordSchema = z.object({
  rawRecordId: z.string().uuid(),
  rawRecordIngestedAt: z.string().datetime({ offset: true }),
  dataSourceId: z.string().uuid(),
  ingestionJobId: z.string().uuid(),
  sourceRecordKey: nullableText,
  sourceRecordHash: z.string().regex(/^[0-9a-f]{64}$/),
  recordType: z.string().min(1).max(100),
  profileId: z.string().uuid(),
  profileVersion: z.number().int().positive(),
  countyFips: z.string().regex(/^\d{5}$/),
  address: normalizedAddressSchema,
  apn: nullableText,
  propertyType: z.enum([
    'single_family',
    'condo',
    'townhome',
    'duplex',
    'triplex',
    'fourplex',
    'manufactured',
    'other',
  ]),
  owner: normalizedOwnerSchema.nullable(),
  yearBuilt: z.number().int().min(1600).max(2200).nullable(),
  bedrooms: nullableNumber,
  bathrooms: nullableNumber,
  buildingSqft: z.number().int().nonnegative().nullable(),
  lotSqft: z.number().int().nonnegative().nullable(),
  observedAt: z.string().datetime({ offset: true }),
  confidence: z.number().min(0).max(1),
});
export type NormalizedPropertyRecord = z.infer<typeof normalizedPropertyRecordSchema>;

export const matchDecisionSchema = z.object({
  decision: z.enum(['matched', 'new', 'review']),
  propertyId: z.string().uuid().nullable(),
  method: z.enum(['parcel_exact', 'address_exact', 'weighted', 'none']),
  score: z.number().min(0).max(1),
  reasons: z.array(z.string().min(1).max(100)).max(20),
});
export type MatchDecision = z.infer<typeof matchDecisionSchema>;

export interface RawRecordForNormalization {
  rawRecordId: string;
  rawRecordIngestedAt: string;
  dataSourceId: string;
  ingestionJobId: string;
  sourceRecordKey: string | null;
  sourceRecordHash: string;
  recordType: string;
  payload: unknown;
  observedAt: string;
}

export interface NormalizationProfile {
  profileId: string;
  dataSourceId: string;
  version: number;
  recordType: string;
  fieldMappings: Record<string, string[]>;
  autoMatchThreshold: number;
  reviewThreshold: number;
}

const mappingPathSchema = z
  .string()
  .min(1)
  .max(500)
  .regex(/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/);

export const normalizationProfileSchema = z
  .object({
    profileId: z.string().uuid(),
    dataSourceId: z.string().uuid(),
    version: z.number().int().positive(),
    recordType: z.string().regex(/^[a-z][a-z0-9_.-]{0,99}$/),
    fieldMappings: z.record(
      z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,99}$/),
      z.array(mappingPathSchema).min(1).max(50),
    ),
    autoMatchThreshold: z.number().min(0.5).max(1),
    reviewThreshold: z.number().min(0.25).max(1),
  })
  .refine((profile) => profile.reviewThreshold <= profile.autoMatchThreshold, {
    message: 'Review threshold cannot exceed auto-match threshold',
    path: ['reviewThreshold'],
  });

export interface PropertyCandidate {
  propertyId: string;
  countyFips: string;
  apn: string | null;
  normalizedAddress: string;
  streetNumber: string | null;
  postalCode: string | null;
}
