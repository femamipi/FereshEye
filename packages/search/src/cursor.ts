import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const cursorPayloadSchema = z.object({
  version: z.literal(1),
  sort: z
    .array(z.union([z.string().max(500), z.number().finite(), z.null()]))
    .min(1)
    .max(4),
  contextDigest: z.string().length(43),
});

export type SearchAfterValue = string | number | null;

export class SearchCursorCodec {
  public constructor(private readonly secret: string) {
    if (Buffer.byteLength(secret) < 32) {
      throw new TypeError('Search cursor secret must contain at least 32 bytes');
    }
  }

  public encode(sort: SearchAfterValue[], context: unknown): string {
    const payload = Buffer.from(
      JSON.stringify({ version: 1, sort, contextDigest: digestContext(context) }),
      'utf8',
    ).toString('base64url');
    return `${payload}.${this.sign(payload)}`;
  }

  public decode(cursor: string, context: unknown): SearchAfterValue[] {
    const parts = cursor.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new TypeError('Invalid search cursor');
    }
    const expected = Buffer.from(this.sign(parts[0]), 'base64url');
    const actual = Buffer.from(parts[1], 'base64url');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new TypeError('Invalid search cursor');
    }
    try {
      const parsed = cursorPayloadSchema.parse(
        JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')),
      );
      if (parsed.contextDigest !== digestContext(context)) {
        throw new TypeError('Invalid search cursor');
      }
      return parsed.sort;
    } catch {
      throw new TypeError('Invalid search cursor');
    }
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.secret).update(payload).digest('base64url');
  }
}

function digestContext(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('base64url');
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return String(JSON.stringify(value));
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}
