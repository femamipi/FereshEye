import { createHash } from 'node:crypto';
import { assertJsonValue, type JsonValue, type SourceRecord } from './contracts.js';

export function canonicalizeJson(value: JsonValue): string {
  assertJsonValue(value);
  return serialize(value);
}

export function hashSourceRecord(record: SourceRecord): string {
  const identity: JsonValue = {
    payload: record.payload,
    recordType: record.recordType,
    sourceRecordKey: record.sourceRecordKey,
  };

  return createHash('sha256').update(canonicalizeJson(identity)).digest('hex');
}

function serialize(value: JsonValue): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => serialize(item)).join(',')}]`;
  }

  const entries = Object.entries(value)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${serialize(item)}`);
  return `{${entries.join(',')}}`;
}
