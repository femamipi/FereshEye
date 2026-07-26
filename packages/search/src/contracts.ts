import { z } from 'zod';

const optionalNumber = (minimum: number, maximum: number) =>
  z.coerce.number().finite().min(minimum).max(maximum).optional();

export const propertySearchDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  propertyId: z.string().uuid(),
  normalizedAddress: z.string().min(1).max(500),
  stateCode: z.enum(['LA', 'CA']),
  countyName: z.string().min(1).max(200),
  city: z.string().max(200).optional(),
  postalCode: z.string().max(20).optional(),
  propertyType: z.string().min(1).max(100),
  bedrooms: z.number().min(0).max(100).optional(),
  bathrooms: z.number().min(0).max(100).optional(),
  buildingSqft: z.number().int().min(0).max(10_000_000).optional(),
  lotSqft: z.number().int().min(0).max(1_000_000_000).optional(),
  location: z
    .object({
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
    })
    .optional(),
  lifecycleStage: z.string().min(1).max(100),
  dataConfidenceScore: z.number().min(0).max(1),
  unifiedScore: z.number().min(0).max(100).optional(),
  riskScore: z.number().min(0).max(100).optional(),
  marketValue: z.number().min(0).max(10_000_000_000).optional(),
  arv: z.number().min(0).max(10_000_000_000).optional(),
  rentEstimate: z.number().min(0).max(10_000_000).optional(),
  updatedAt: z.string().datetime({ offset: true }),
});

export type PropertySearchDocument = z.infer<typeof propertySearchDocumentSchema>;

const commaSeparated = z
  .union([z.string(), z.array(z.string())])
  .transform((value) => (Array.isArray(value) ? value : value.split(',')))
  .transform((values) => values.map((value) => value.trim()).filter(Boolean))
  .pipe(z.array(z.string().min(1).max(100)).max(20));

export const propertySearchQuerySchema = z
  .object({
    query: z.string().trim().min(2).max(200).optional(),
    stateCode: z.enum(['LA', 'CA']).optional(),
    countyName: z.string().trim().min(1).max(200).optional(),
    city: z.string().trim().min(1).max(200).optional(),
    postalCode: z.string().trim().min(1).max(20).optional(),
    propertyTypes: commaSeparated.optional(),
    lifecycleStages: commaSeparated.optional(),
    minBedrooms: optionalNumber(0, 100),
    maxBedrooms: optionalNumber(0, 100),
    minBathrooms: optionalNumber(0, 100),
    maxBathrooms: optionalNumber(0, 100),
    minBuildingSqft: optionalNumber(0, 10_000_000),
    maxBuildingSqft: optionalNumber(0, 10_000_000),
    minScore: optionalNumber(0, 100),
    maxRisk: optionalNumber(0, 100),
    minMarketValue: optionalNumber(0, 10_000_000_000),
    maxMarketValue: optionalNumber(0, 10_000_000_000),
    minLatitude: optionalNumber(-90, 90),
    maxLatitude: optionalNumber(-90, 90),
    minLongitude: optionalNumber(-180, 180),
    maxLongitude: optionalNumber(-180, 180),
    sort: z
      .enum(['relevance', 'score_desc', 'risk_asc', 'updated_desc', 'market_value_asc'])
      .default('relevance'),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z.string().max(2000).optional(),
  })
  .superRefine((value, context) => {
    const orderedPairs: Array<[number | undefined, number | undefined, string]> = [
      [value.minBedrooms, value.maxBedrooms, 'bedrooms'],
      [value.minBathrooms, value.maxBathrooms, 'bathrooms'],
      [value.minBuildingSqft, value.maxBuildingSqft, 'buildingSqft'],
      [value.minMarketValue, value.maxMarketValue, 'marketValue'],
      [value.minLatitude, value.maxLatitude, 'latitude'],
      [value.minLongitude, value.maxLongitude, 'longitude'],
    ];
    for (const [minimum, maximum, name] of orderedPairs) {
      if (minimum !== undefined && maximum !== undefined && minimum > maximum) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Minimum ${name} cannot exceed maximum ${name}`,
        });
      }
    }
    const bounds = [value.minLatitude, value.maxLatitude, value.minLongitude, value.maxLongitude];
    if (
      bounds.some((bound) => bound !== undefined) &&
      bounds.some((bound) => bound === undefined)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'All four geographic bounds are required together',
      });
    }
    if (
      value.minLatitude !== undefined &&
      value.maxLatitude !== undefined &&
      value.minLongitude !== undefined &&
      value.maxLongitude !== undefined &&
      (value.maxLatitude - value.minLatitude > 5 || value.maxLongitude - value.minLongitude > 5)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Search bounds may span at most five degrees',
      });
    }
  });

export type PropertySearchQuery = z.infer<typeof propertySearchQuerySchema>;

export interface PropertySearchHit {
  property: PropertySearchDocument;
  relevance: number | null;
}

export interface PropertySearchResult {
  items: PropertySearchHit[];
  total: number;
  totalRelation: 'eq' | 'gte';
  nextCursor: string | null;
  tookMs: number;
}

export const clusterQuerySchema = z
  .object({
    minLatitude: z.coerce.number().min(-90).max(90),
    maxLatitude: z.coerce.number().min(-90).max(90),
    minLongitude: z.coerce.number().min(-180).max(180),
    maxLongitude: z.coerce.number().min(-180).max(180),
    zoom: z.coerce.number().int().min(0).max(18),
    stateCode: z.enum(['LA', 'CA']).optional(),
    minScore: optionalNumber(0, 100),
    maxRisk: optionalNumber(0, 100),
  })
  .superRefine((value, context) => {
    if (
      value.maxLatitude <= value.minLatitude ||
      value.maxLongitude <= value.minLongitude ||
      value.maxLatitude - value.minLatitude > 10 ||
      value.maxLongitude - value.minLongitude > 10
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Cluster bounds must be ordered and span at most ten degrees',
      });
    }
  });

export type ClusterQuery = z.infer<typeof clusterQuerySchema>;

export interface PropertyCluster {
  key: string;
  latitude: number;
  longitude: number;
  propertyCount: number;
  averageScore: number | null;
}

export interface PropertyClusterResult {
  clusters: PropertyCluster[];
  tookMs: number;
}
