import { z } from 'zod';

export type JsonPrimitive = boolean | number | string | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface SourceLicense {
  type: string;
  redistributionAllowed: boolean;
  commercialUseAllowed: boolean;
}

export interface SourceRecord {
  sourceRecordKey: string | null;
  recordType: string;
  payload: JsonValue;
  sourceUri: string | null;
  observedAt: string;
  license: SourceLicense;
  metadata: Record<string, JsonValue>;
}

export interface AcquisitionCheckpoint {
  streamName: string;
  cursor: JsonValue;
  version: number;
}

export interface AcquisitionWindow {
  start: string;
  end: string;
}

export interface AcquisitionPage {
  records: SourceRecord[];
  nextCursor: JsonValue | null;
  sourceSnapshotUri: string | null;
}

export interface AcquisitionContext {
  dataSourceId: string;
  checkpoint: AcquisitionCheckpoint | null;
  maxPages: number;
  maxRecords: number;
  window: AcquisitionWindow | null;
  signal: AbortSignal;
}

export interface SourceConnector {
  readonly connectorType: string;
  read(context: AcquisitionContext): AsyncIterable<AcquisitionPage>;
}

const sourceLicenseSchema = z.object({
  type: z.string().trim().min(1).max(100),
  redistributionAllowed: z.boolean(),
  commercialUseAllowed: z.boolean(),
});

const sourceRecordEnvelopeSchema = z.object({
  sourceRecordKey: z.string().trim().min(1).max(512).nullable(),
  recordType: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z][a-z0-9_.-]*$/),
  payload: z.unknown(),
  sourceUri: z.string().url().max(2_048).nullable(),
  observedAt: z.string().datetime({ offset: true }),
  license: sourceLicenseSchema,
  metadata: z.record(z.unknown()),
});

export function parseSourceRecord(input: unknown): SourceRecord {
  const parsed = sourceRecordEnvelopeSchema.parse(input);
  assertJsonValue(parsed.payload, 'payload');
  assertJsonValue(parsed.metadata, 'metadata');

  return parsed as SourceRecord;
}

export function assertJsonValue(value: unknown, path = 'value'): asserts value is JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => assertJsonValue(item, `${path}[${index}]`));
    return;
  }

  if (typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError(`${path} must contain only plain JSON objects`);
    }
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) {
        throw new TypeError(`${path}.${key} cannot be undefined`);
      }
      assertJsonValue(item, `${path}.${key}`);
    }
    return;
  }

  throw new TypeError(`${path} must contain only JSON-compatible values`);
}
