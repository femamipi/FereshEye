import { z } from 'zod';

export const coordinateSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  })
  .strict();
export type Coordinate = z.infer<typeof coordinateSchema>;

export const coordinateMethodSchema = z.enum([
  'source_coordinate',
  'parcel_centroid',
  'address_geocode',
]);
export type CoordinateMethod = z.infer<typeof coordinateMethodSchema>;

export const coordinateEvidenceSchema = z
  .object({
    coordinate: coordinateSchema,
    method: coordinateMethodSchema,
    confidence: z.number().finite().min(0).max(1),
    observedAt: z.string().datetime({ offset: true }),
    dataSourceId: z.string().uuid().nullable(),
    rawRecordId: z.string().uuid().nullable(),
    rawRecordIngestedAt: z.string().datetime({ offset: true }).nullable(),
  })
  .strict()
  .refine(
    (value) =>
      (value.rawRecordId === null && value.rawRecordIngestedAt === null) ||
      (value.rawRecordId !== null && value.rawRecordIngestedAt !== null),
    {
      message: 'Raw record identifier and partition timestamp must be provided together',
      path: ['rawRecordId'],
    },
  );
export type CoordinateEvidence = z.infer<typeof coordinateEvidenceSchema>;

export const viewportSchema = z
  .object({
    west: z.coerce.number().finite().min(-180).max(180),
    south: z.coerce.number().finite().min(-90).max(90),
    east: z.coerce.number().finite().min(-180).max(180),
    north: z.coerce.number().finite().min(-90).max(90),
    limit: z.coerce.number().int().min(1).max(1_000).default(250),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.west >= value.east) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['east'],
        message: 'East must be greater than west',
      });
    }
    if (value.south >= value.north) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['north'],
        message: 'North must be greater than south',
      });
    }
    if (
      value.east - value.west > 1 ||
      value.north - value.south > 1 ||
      (value.east - value.west) * (value.north - value.south) > 1
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Viewport span and area cannot exceed one degree',
      });
    }
  });
export type Viewport = z.infer<typeof viewportSchema>;

export const spatialAsOfDateSchema = z.string().date();

export const spatialEnrichmentRequestSchema = z
  .object({
    ingestionJobId: z.string().uuid(),
    dataSourceId: z.string().uuid(),
    workerId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/),
    batchSize: z.number().int().min(1).max(1_000).default(250),
    asOfDate: spatialAsOfDateSchema.optional(),
  })
  .strict();
export type SpatialEnrichmentRequest = z.infer<typeof spatialEnrichmentRequestSchema>;

export const spatialEnrichmentCountersSchema = z
  .object({
    propertiesRead: z.number().int().nonnegative(),
    coordinatesUpdated: z.number().int().nonnegative(),
    neighborhoodsAssigned: z.number().int().nonnegative(),
    schoolsAssigned: z.number().int().nonnegative(),
    crimeStatisticsUpdated: z.number().int().nonnegative(),
    floodRisksUpdated: z.number().int().nonnegative(),
    hazardExposuresUpdated: z.number().int().nonnegative(),
    environmentalRisksUpdated: z.number().int().nonnegative(),
  })
  .strict();
export type SpatialEnrichmentCounters = z.infer<typeof spatialEnrichmentCountersSchema>;

const methodConfidenceCeiling: Record<CoordinateMethod, number> = {
  source_coordinate: 0.98,
  parcel_centroid: 0.9,
  address_geocode: 0.85,
};

export function coordinateConfidence(
  method: CoordinateMethod,
  sourceConfidence: number | null,
): number {
  const confidence =
    sourceConfidence === null
      ? methodConfidenceCeiling[method]
      : Math.min(methodConfidenceCeiling[method], Math.max(0, sourceConfidence));
  return Number(confidence.toFixed(4));
}
