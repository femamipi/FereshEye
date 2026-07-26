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
import { redactUrlSearchParameters, SourceHttpError, type SecureHttpClient } from '../http.js';

export type ResolvedCredential =
  { kind: 'bearer'; token: string } | { kind: 'header'; name: string; value: string };

export interface CredentialResolver {
  resolve(secretReference: string, signal: AbortSignal): Promise<ResolvedCredential>;
}

const licensedJsonConfigSchema = z
  .object({
    recordType: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[a-z][a-z0-9_.-]*$/),
    sourceKeyField: z.string().trim().min(1).max(255),
    observedAtField: z.string().trim().min(1).max(255).optional(),
    recordsPath: z.string().trim().min(1).max(255).default('records'),
    nextCursorPath: z.string().trim().min(1).max(255).default('next_cursor'),
    cursorParameter: z.string().trim().min(1).max(100).default('cursor'),
    pageSizeParameter: z.string().trim().min(1).max(100).default('limit'),
    pageSize: z.number().int().min(1).max(10_000).default(1_000),
    windowStartParameter: z.string().trim().min(1).max(100).optional(),
    windowEndParameter: z.string().trim().min(1).max(100).optional(),
    staticQuery: z.record(z.string().max(2_000)).default({}),
  })
  .superRefine((value, context) => {
    if (Boolean(value.windowStartParameter) !== Boolean(value.windowEndParameter)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['windowStartParameter'],
        message: 'Licensed window parameter names must be configured together',
      });
    }
  });

export type LicensedJsonConnectorConfig = z.input<typeof licensedJsonConfigSchema>;

export class LicensedJsonConnector implements SourceConnector {
  readonly connectorType = 'licensed_json';
  private readonly config: z.output<typeof licensedJsonConfigSchema>;

  constructor(
    config: LicensedJsonConnectorConfig,
    private readonly credentialSecretRef: string,
    private readonly license: SourceLicense,
    private readonly credentialResolver: CredentialResolver,
    private readonly http: SecureHttpClient,
  ) {
    this.config = licensedJsonConfigSchema.parse(config);
    if (!credentialSecretRef.trim()) {
      throw new TypeError('Licensed connector requires a secret-manager reference');
    }
    if (!license.commercialUseAllowed || license.type === 'public_record') {
      throw new TypeError('Licensed connector requires approved commercial-use license terms');
    }
  }

  async *read(context: AcquisitionContext): AsyncIterable<AcquisitionPage> {
    let cursor = parseCursor(context.checkpoint?.cursor);
    let recordsRead = 0;
    const credential = await this.credentialResolver.resolve(
      this.credentialSecretRef,
      context.signal,
    );
    const credentialHeaders = toCredentialHeaders(credential);

    for (let pageNumber = 0; pageNumber < context.maxPages; pageNumber += 1) {
      if (recordsRead >= context.maxRecords) {
        return;
      }
      const pageSize = Math.min(this.config.pageSize, context.maxRecords - recordsRead);
      const response = await this.http.getJson(this.buildPath(cursor, pageSize, context.window), {
        headers: credentialHeaders,
        signal: context.signal,
      });
      const sourceUri = redactUrlSearchParameters(response.url, [this.config.cursorParameter]);
      const rows = getObjectArray(response.data, this.config.recordsPath);
      const records = rows
        .slice(0, context.maxRecords - recordsRead)
        .map((row) => this.mapRow(row, sourceUri));
      recordsRead += records.length;
      const nextCursor = getOptionalCursor(response.data, this.config.nextCursorPath);
      const hasMore = nextCursor !== null && records.length > 0;

      yield {
        records,
        nextCursor: hasMore ? { value: nextCursor } : null,
        sourceSnapshotUri: sourceUri,
      };

      if (!hasMore) {
        return;
      }
      cursor = nextCursor;
    }
  }

  private buildPath(
    cursor: string | number | null,
    pageSize: number,
    window: AcquisitionContext['window'],
  ): string {
    const parameters = new URLSearchParams(this.config.staticQuery);
    parameters.set(this.config.pageSizeParameter, String(pageSize));
    if (cursor !== null) {
      parameters.set(this.config.cursorParameter, String(cursor));
    }
    if (window) {
      if (!this.config.windowStartParameter || !this.config.windowEndParameter) {
        throw new TypeError('Licensed incremental windows require window parameter names');
      }
      parameters.set(this.config.windowStartParameter, toIsoTimestamp(window.start));
      parameters.set(this.config.windowEndParameter, toIsoTimestamp(window.end));
    }
    return `?${parameters.toString()}`;
  }

  private mapRow(row: Record<string, JsonValue>, sourceUri: string): SourceRecord {
    const sourceKey = getPath(row, this.config.sourceKeyField);
    if (
      sourceKey === null ||
      sourceKey === undefined ||
      (typeof sourceKey !== 'string' && typeof sourceKey !== 'number')
    ) {
      throw new SourceHttpError(
        `Licensed row is missing scalar source key ${this.config.sourceKeyField}`,
        null,
        false,
      );
    }

    return parseSourceRecord({
      sourceRecordKey: String(sourceKey),
      recordType: this.config.recordType,
      payload: row,
      sourceUri,
      observedAt: this.config.observedAtField
        ? parseObservedAt(getPath(row, this.config.observedAtField))
        : new Date().toISOString(),
      license: this.license,
      metadata: {
        connectorType: this.connectorType,
        credentialReferenceUsed: true,
      },
    });
  }
}

function toIsoTimestamp(value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    throw new TypeError('Licensed acquisition window must contain valid timestamps');
  }
  return timestamp.toISOString();
}

function toCredentialHeaders(credential: ResolvedCredential): Record<string, string> {
  if (credential.kind === 'bearer') {
    if (!credential.token.trim()) {
      throw new TypeError('Resolved bearer credential is empty');
    }
    return { authorization: `Bearer ${credential.token}` };
  }

  const normalizedName = credential.name.trim().toLowerCase();
  if (
    !/^x-[a-z0-9-]{1,100}$/.test(normalizedName) ||
    !credential.value ||
    credential.value.includes('\r') ||
    credential.value.includes('\n')
  ) {
    throw new TypeError('Resolved credential header is invalid');
  }
  return { [normalizedName]: credential.value };
}

function getObjectArray(value: JsonValue, path: string): Array<Record<string, JsonValue>> {
  const records = getPath(value, path);
  if (!Array.isArray(records)) {
    throw new SourceHttpError(`Licensed response path ${path} must be an array`, null, false);
  }
  return records.map((record) => {
    if (record === null || Array.isArray(record) || typeof record !== 'object') {
      throw new SourceHttpError('Licensed response record must be an object', null, false);
    }
    return record;
  });
}

function getOptionalCursor(value: JsonValue, path: string): string | number | null {
  const cursor = getPath(value, path);
  if (cursor === undefined || cursor === null || cursor === '') {
    return null;
  }
  if (typeof cursor !== 'string' && typeof cursor !== 'number') {
    throw new SourceHttpError('Licensed next cursor must be a string or number', null, false);
  }
  return cursor;
}

function getPath(value: JsonValue, path: string): JsonValue | undefined {
  let current: JsonValue | undefined = value;
  for (const segment of path.split('.')) {
    if (
      current === undefined ||
      current === null ||
      Array.isArray(current) ||
      typeof current !== 'object'
    ) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
}

function parseCursor(cursor: JsonValue | undefined): string | number | null {
  if (cursor === undefined || cursor === null) {
    return null;
  }
  if (
    Array.isArray(cursor) ||
    typeof cursor !== 'object' ||
    (typeof cursor.value !== 'string' && typeof cursor.value !== 'number')
  ) {
    throw new TypeError('Licensed checkpoint cursor must contain a scalar value');
  }
  return cursor.value;
}

function parseObservedAt(value: JsonValue | undefined): string {
  try {
    if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
      return new Date(value).toISOString();
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return new Date(value).toISOString();
    }
  } catch {
    // Provider timestamps outside the JavaScript date range are invalid input.
  }
  throw new SourceHttpError('Licensed observed-at field is not a valid timestamp', null, false);
}
