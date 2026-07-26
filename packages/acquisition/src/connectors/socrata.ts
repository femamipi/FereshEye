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

const socrataConfigSchema = z.object({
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
    .regex(/^[A-Za-z_:][A-Za-z0-9_:.-]*$/)
    .optional(),
  pageSize: z.number().int().min(1).max(50_000).default(5_000),
  order: z.string().trim().min(1).max(1_000),
  select: z.string().trim().min(1).max(4_000).optional(),
  where: z.string().trim().min(1).max(4_000).optional(),
});

export type SocrataConnectorConfig = z.input<typeof socrataConfigSchema>;

export class SocrataConnector implements SourceConnector {
  readonly connectorType = 'socrata';
  private readonly config: z.output<typeof socrataConfigSchema>;

  constructor(
    config: SocrataConnectorConfig,
    private readonly license: SourceLicense,
    private readonly http: SecureHttpClient,
  ) {
    this.config = socrataConfigSchema.parse(config);
  }

  async *read(context: AcquisitionContext): AsyncIterable<AcquisitionPage> {
    let offset = parseOffset(context.checkpoint?.cursor);
    let recordsRead = 0;

    for (let pageNumber = 0; pageNumber < context.maxPages; pageNumber += 1) {
      if (recordsRead >= context.maxRecords) {
        return;
      }
      const pageSize = Math.min(this.config.pageSize, context.maxRecords - recordsRead);
      const response = await this.http.getJson(this.buildPath(offset, pageSize, context.window), {
        signal: context.signal,
      });
      const rows = parseRows(response.data);
      const records = rows
        .slice(0, context.maxRecords - recordsRead)
        .map((row) => this.mapRow(row, response.url));
      recordsRead += records.length;
      offset += rows.length;
      const hasMore = rows.length >= pageSize && records.length > 0;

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

  private buildPath(
    offset: number,
    pageSize: number,
    window: AcquisitionContext['window'],
  ): string {
    const parameters = new URLSearchParams({
      $limit: String(pageSize),
      $offset: String(offset),
      $order: this.config.order,
    });
    if (this.config.select) {
      parameters.set('$select', this.config.select);
    }
    const where = this.buildWhere(window);
    if (where) {
      parameters.set('$where', where);
    }
    return `?${parameters.toString()}`;
  }

  private buildWhere(window: AcquisitionContext['window']): string | undefined {
    if (!window) {
      return this.config.where;
    }
    if (!this.config.observedAtField) {
      throw new TypeError('Socrata incremental windows require observedAtField');
    }
    const predicate = `${this.config.observedAtField} >= '${toIsoTimestamp(window.start)}' AND ${this.config.observedAtField} < '${toIsoTimestamp(window.end)}'`;
    return this.config.where ? `(${this.config.where}) AND (${predicate})` : predicate;
  }

  private mapRow(row: Record<string, JsonValue>, sourceUri: string): SourceRecord {
    const sourceKeyValue = row[this.config.sourceKeyField];
    if (typeof sourceKeyValue !== 'string' && typeof sourceKeyValue !== 'number') {
      throw new SourceHttpError(
        `Socrata row is missing scalar source key field ${this.config.sourceKeyField}`,
        null,
        false,
      );
    }

    return parseSourceRecord({
      sourceRecordKey: String(sourceKeyValue),
      recordType: this.config.recordType,
      payload: row,
      sourceUri,
      observedAt: this.config.observedAtField
        ? parseObservedAt(row[this.config.observedAtField])
        : new Date().toISOString(),
      license: this.license,
      metadata: { connectorType: this.connectorType },
    });
  }
}

function toIsoTimestamp(value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    throw new TypeError('Socrata acquisition window must contain valid timestamps');
  }
  return timestamp.toISOString();
}

function parseRows(value: JsonValue): Array<Record<string, JsonValue>> {
  if (!Array.isArray(value)) {
    throw new SourceHttpError('Socrata response must be an array', null, false);
  }
  return value.map((row) => {
    if (row === null || Array.isArray(row) || typeof row !== 'object') {
      throw new SourceHttpError('Socrata row must be an object', null, false);
    }
    return row;
  });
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
    throw new TypeError('Socrata checkpoint cursor must contain a non-negative integer offset');
  }
  return cursor.offset;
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
  throw new SourceHttpError('Socrata observed-at field is not a valid timestamp', null, false);
}
