import { createHash } from 'node:crypto';
import {
  featureSetManifestSchema,
  featureVectorSchema,
  type FeatureSetManifest,
  type FeatureSnapshot,
  type FeatureVector,
} from './contracts.js';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Canonical JSON requires finite numbers');
    return Object.is(value, -0) ? '0' : JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  throw new TypeError('Canonical JSON contains an unsupported value');
}

export function sha256Canonical(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export function validateFeatureVector(
  manifestInput: FeatureSetManifest,
  vectorInput: FeatureVector,
): FeatureVector {
  const manifest = featureSetManifestSchema.parse(manifestInput);
  const vector = featureVectorSchema.parse(vectorInput);
  const definitions = new Map(manifest.features.map((feature) => [feature.name, feature]));
  for (const key of Object.keys(vector)) {
    if (!definitions.has(key)) throw new TypeError(`Unknown feature: ${key}`);
  }
  const normalized: FeatureVector = {};
  for (const definition of manifest.features) {
    let value = vector[definition.name];
    if (value === undefined || value === null) {
      value = definition.defaultValue ?? null;
    }
    if (value === null) {
      if (definition.required)
        throw new TypeError(`Required feature is missing: ${definition.name}`);
      normalized[definition.name] = null;
      continue;
    }
    if (
      (definition.dataType === 'number' && typeof value !== 'number') ||
      (definition.dataType === 'boolean' && typeof value !== 'boolean')
    ) {
      throw new TypeError(`Feature has incorrect type: ${definition.name}`);
    }
    if (typeof value === 'number') {
      if (definition.minimum !== undefined && value < definition.minimum) {
        throw new TypeError(`Feature is below minimum: ${definition.name}`);
      }
      if (definition.maximum !== undefined && value > definition.maximum) {
        throw new TypeError(`Feature is above maximum: ${definition.name}`);
      }
    }
    normalized[definition.name] = value;
  }
  return normalized;
}

export function createFeatureSnapshot(
  propertyId: string,
  manifestInput: FeatureSetManifest,
  vectorInput: FeatureVector,
  observedAt: string,
): FeatureSnapshot {
  const manifest = featureSetManifestSchema.parse(manifestInput);
  const features = validateFeatureVector(manifest, vectorInput);
  const parsedObservedAt = new Date(observedAt);
  if (Number.isNaN(parsedObservedAt.valueOf()))
    throw new TypeError('Invalid feature observation time');
  return {
    propertyId,
    featureSetName: manifest.name,
    featureSetVersion: manifest.version,
    observedAt: parsedObservedAt.toISOString(),
    features,
    featureHash: sha256Canonical(features),
  };
}
