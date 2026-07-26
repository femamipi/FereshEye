import { z } from 'zod';
import {
  parseSourceRecord,
  type AcquisitionContext,
  type AcquisitionPage,
  type JsonValue,
  type SourceConnector,
  type SourceLicense,
  type SourceRecord,
} from '../contracts.js';
import { SourceHttpError, type SecureHttpClient } from '../http.js';

const arcGisConfigSchema = z.object({
  recordType: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z][a-z0-9_.-]*$/),
  sourceKeyField: z.string().trim().min(1).max(255),
  observedAtField: z
    .string()
    .trim()
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
    .optional(),
  pageSize: z.number().int().min(1).max(2_000).default(1_000),
  where: z.string().trim().min(1).max(2_000).default('1=1'),
  outFields: z.array(z.string().trim().min(1).max(255)).min(1).default(['*']),
  orderByFields: z.array(z.string().trim().min(1).max(255)).min(1),
  includeGeometry: z.boolean().default(true),
});

export type ArcGisConnectorConfig = z.input<typeof arcGisConfigSchema>;

interface ArcGisFeature {
  attributes: Record<string, JsonValue>;
  geometry?: JsonValue;
}

interface ArcGisPage {
  features: ArcGisFeature[];
  exceededTransferLimit?: boolean;
}

export class ArcGisFeatureServiceConnector implements SourceConnector {
  readonly connectorType = 'arcgis_feature_service';
  private readonly config: z.output<typeof arcGisConfigSchema>;

  constructor(
    config: ArcGisConnectorConfig,
    private readonly license: SourceLicense,
    private readonly http: SecureHttpClient,
  ) {
    this.config = arcGisConfigSchema.parse(config);
  }

  async *read(context: AcquisitionContext): AsyncIterable<AcquisitionPage> {
    let offset = parseOffset(context.checkpoint?.cursor);
    let recordsRead = 0;

    for (let pageNumber = 0; pageNumber < context.maxPages; pageNumber += 1) {
      if (recordsRead >= context.maxRecords) {
        return;
      }
      const remaining = context.maxRecords - recordsRead;
      const pageSize = Math.min(this.config.pageSize, remaining);
      const url = this.buildUrl(offset, pageSize, context.window);
      const response = await this.http.getJson(url, { signal: context.signal });
      const page = parseArcGisPage(response.data);
      const features = page.features.slice(0, remaining);
      const records = features.map((feature) => this.mapFeature(feature, response.url));
      recordsRead += records.length;

      const hasMore =
        records.length > 0 && (page.exceededTransferLimit ?? page.features.length >= pageSize);
      offset += page.features.length;

      yield {
        records,
        nextCursor: hasMore ? { offset } : null,
        sourceSnapshotUri: response.url,
      };

      if (!hasMore) {
        return;
      }
    }
  }

  private buildUrl(offset: number, pageSize: number, window: AcquisitionContext['window']): string {
    const parameters = new URLSearchParams();
    parameters.set('f', 'json');
    parameters.set('where', this.buildWhere(window));
    parameters.set('outFields', this.config.outFields.join(','));
    parameters.set('orderByFields', this.config.orderByFields.join(','));
    parameters.set('returnGeometry', String(this.config.includeGeometry));
    parameters.set('resultOffset', String(offset));
    parameters.set('resultRecordCount', String(pageSize));
    return `query?${parameters.toString()}`;
  }

  private buildWhere(window: AcquisitionContext['window']): string {
    if (!window) {
      return this.config.where;
    }
    if (!this.config.observedAtField) {
      throw new TypeError('ArcGIS incremental windows require observedAtField');
    }
    const start = toArcGisTimestamp(window.start);
    const end = toArcGisTimestamp(window.end);
    return `(${this.config.where}) AND (${this.config.observedAtField} >= TIMESTAMP '${start}' AND ${this.config.observedAtField} < TIMESTAMP '${end}')`;
  }

  private mapFeature(feature: ArcGisFeature, sourceUri: string): SourceRecord {
    const sourceKeyValue = feature.attributes[this.config.sourceKeyField];
    if (typeof sourceKeyValue !== 'string' && typeof sourceKeyValue !== 'number') {
      throw new SourceHttpError(
        `ArcGIS feature is missing scalar source key field ${this.config.sourceKeyField}`,
        null,
        false,
      );
    }
    const observedAt = this.config.observedAtField
      ? parseObservedAt(feature.attributes[this.config.observedAtField])
      : new Date().toISOString();
    const payload: JsonValue = this.config.includeGeometry
      ? {
          attributes: feature.attributes,
          geometry: feature.geometry ?? null,
        }
      : { attributes: feature.attributes };

    return parseSourceRecord({
      sourceRecordKey: String(sourceKeyValue),
      recordType: this.config.recordType,
      payload,
      sourceUri,
      observedAt,
      license: this.license,
      metadata: { connectorType: this.connectorType },
    });
  }
}

function toArcGisTimestamp(value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    throw new TypeError('ArcGIS acquisition window must contain valid timestamps');
  }
  return timestamp
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d{3}Z$/, '');
}

function parseArcGisPage(value: JsonValue): ArcGisPage {
  if (value === null || Array.isArray(value) || typeof value !== 'object') {
    throw new SourceHttpError('ArcGIS response must be an object', null, false);
  }
  if ('error' in value) {
    throw new SourceHttpError('ArcGIS returned an error envelope', null, false);
  }
  if (!Array.isArray(value.features)) {
    throw new SourceHttpError('ArcGIS response is missing features', null, false);
  }

  const features = value.features.map((feature) => {
    if (feature === null || Array.isArray(feature) || typeof feature !== 'object') {
      throw new SourceHttpError('ArcGIS feature must be an object', null, false);
    }
    const attributes = feature.attributes;
    if (attributes === null || Array.isArray(attributes) || typeof attributes !== 'object') {
      throw new SourceHttpError('ArcGIS feature is missing attributes', null, false);
    }
    return {
      attributes,
      geometry: feature.geometry,
    };
  });

  return {
    features,
    exceededTransferLimit:
      typeof value.exceededTransferLimit === 'boolean' ? value.exceededTransferLimit : undefined,
  };
}

function parseOffset(cursor: JsonValue | undefined): number {
  if (cursor === undefined || cursor === null) {
    return 0;
  }
  if (
    Array.isArray(cursor) ||
    typeof cursor !== 'object' ||
    typeof cursor.offset !== 'number' ||
    !Number.isInteger(cursor.offset) ||
    cursor.offset < 0
  ) {
    throw new TypeError('ArcGIS checkpoint cursor must contain a non-negative integer offset');
  }
  return cursor.offset;
}

function parseObservedAt(value: JsonValue | undefined): string {
  try {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return new Date(value).toISOString();
    }
    if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
      return new Date(value).toISOString();
    }
  } catch {
    // Provider timestamps outside the JavaScript date range are invalid input.
  }
  throw new SourceHttpError('ArcGIS observed-at field is not a valid timestamp', null, false);
}
