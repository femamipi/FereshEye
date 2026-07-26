import { z } from 'zod';

const identifier = z.string().regex(/^[a-z][a-z0-9_]{0,99}$/);
const version = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/);
const finiteNumber = z.number().finite();

export const featureDefinitionSchema = z
  .object({
    name: identifier,
    description: z.string().trim().min(1).max(500),
    dataType: z.enum(['number', 'boolean']),
    required: z.boolean(),
    minimum: finiteNumber.optional(),
    maximum: finiteNumber.optional(),
    defaultValue: z.union([finiteNumber, z.boolean()]).optional(),
  })
  .superRefine((feature, context) => {
    if (
      feature.minimum !== undefined &&
      feature.maximum !== undefined &&
      feature.minimum > feature.maximum
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Feature minimum cannot exceed maximum',
      });
    }
    if (
      feature.defaultValue !== undefined &&
      ((feature.dataType === 'number' && typeof feature.defaultValue !== 'number') ||
        (feature.dataType === 'boolean' && typeof feature.defaultValue !== 'boolean'))
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Feature default must match its data type',
      });
    }
  });

export type FeatureDefinition = z.infer<typeof featureDefinitionSchema>;

export const featureSetManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    name: identifier,
    version,
    entityType: z.literal('property'),
    features: z.array(featureDefinitionSchema).min(1).max(500),
  })
  .superRefine((manifest, context) => {
    if (
      new Set(manifest.features.map((feature) => feature.name)).size !== manifest.features.length
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Feature names must be unique',
      });
    }
  });

export type FeatureSetManifest = z.infer<typeof featureSetManifestSchema>;

export const featureValueSchema = z.union([finiteNumber, z.boolean(), z.null()]);
export const featureVectorSchema = z
  .record(identifier, featureValueSchema)
  .superRefine((features, context) => {
    if (Object.keys(features).length > 500) {
      context.addIssue({
        code: z.ZodIssueCode.too_big,
        maximum: 500,
        inclusive: true,
        type: 'array',
        message: 'Feature vectors may contain at most 500 values',
      });
    }
  });

export type FeatureVector = z.infer<typeof featureVectorSchema>;

export const modelArtifactSchema = z
  .object({
    schemaVersion: z.literal(1),
    runtimeKind: z.literal('safe_linear_v1'),
    modelType: z.enum(['linear_regression', 'logistic_regression']),
    predictionType: identifier,
    featureSetName: identifier,
    featureSetVersion: version,
    featureOrder: z.array(identifier).min(1).max(500),
    coefficients: z.array(finiteNumber).min(1).max(500),
    intercept: finiteNumber,
    means: z.array(finiteNumber).max(500).optional(),
    scales: z.array(finiteNumber.positive()).max(500).optional(),
    imputationValues: z.array(finiteNumber).max(500).optional(),
    outputMinimum: finiteNumber.optional(),
    outputMaximum: finiteNumber.optional(),
    residualStandardDeviation: finiteNumber.nonnegative().optional(),
    confidenceCalibration: z.number().min(0).max(1).default(1),
  })
  .superRefine((artifact, context) => {
    const length = artifact.featureOrder.length;
    for (const [name, values] of [
      ['coefficients', artifact.coefficients],
      ['means', artifact.means],
      ['scales', artifact.scales],
      ['imputationValues', artifact.imputationValues],
    ] as const) {
      if (values && values.length !== length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [name],
          message: `${name} length must equal featureOrder length`,
        });
      }
    }
    if (new Set(artifact.featureOrder).size !== length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['featureOrder'],
        message: 'Model feature names must be unique',
      });
    }
    if (
      artifact.outputMinimum !== undefined &&
      artifact.outputMaximum !== undefined &&
      artifact.outputMinimum > artifact.outputMaximum
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Output minimum cannot exceed maximum',
      });
    }
  });

export type ModelArtifact = z.infer<typeof modelArtifactSchema>;

export const registeredModelArtifactSchema = z.object({
  modelVersionId: z.string().uuid(),
  predictionType: identifier,
  featureSetName: identifier,
  featureSetVersion: version,
  artifactUri: z.string().min(1).max(2000),
  artifactSha256: z.string().regex(/^[a-f0-9]{64}$/),
  artifactSizeBytes: z.number().int().min(1).max(5_000_000),
  runtimeKind: z.literal('safe_linear_v1'),
});

export type RegisteredModelArtifact = z.infer<typeof registeredModelArtifactSchema>;

export interface FeatureSnapshot {
  propertyId: string;
  featureSetName: string;
  featureSetVersion: string;
  observedAt: string;
  features: FeatureVector;
  featureHash: string;
}

export interface FeatureContribution {
  feature: string;
  value: number;
  contribution: number;
}

export interface ModelPrediction {
  predictionType: string;
  numericValue: number;
  confidence: number;
  intervalLow: number | null;
  intervalHigh: number | null;
  missingFeatures: string[];
  contributions: FeatureContribution[];
}
