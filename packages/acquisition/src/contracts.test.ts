import { describe, expect, it } from 'vitest';
import { canonicalizeJson, hashSourceRecord, parseSourceRecord } from './index.js';

const record = {
  sourceRecordKey: 'parcel-123',
  recordType: 'assessor.property',
  payload: { bedrooms: 3, address: { city: 'New Orleans', state: 'LA' } },
  sourceUri: 'https://data.example.gov/records/parcel-123',
  observedAt: '2026-07-24T18:00:00.000Z',
  license: {
    type: 'public_record',
    redistributionAllowed: true,
    commercialUseAllowed: true,
  },
  metadata: { jurisdiction: 'Orleans Parish' },
};

describe('acquisition contracts', () => {
  it('validates legally relevant source provenance', () => {
    expect(parseSourceRecord(record)).toEqual(record);
  });

  it('rejects invalid record types, URLs, dates, and non-JSON payload values', () => {
    expect(() => parseSourceRecord({ ...record, recordType: 'Assessor Record' })).toThrow();
    expect(() => parseSourceRecord({ ...record, sourceUri: 'not-a-url' })).toThrow();
    expect(() => parseSourceRecord({ ...record, observedAt: 'yesterday' })).toThrow();
    expect(() =>
      parseSourceRecord({ ...record, payload: { amount: Number.POSITIVE_INFINITY } }),
    ).toThrow('JSON-compatible');
    expect(() => parseSourceRecord({ ...record, payload: new Date() })).toThrow('plain JSON');
  });

  it('canonicalizes object keys recursively and hashes stable record identity', () => {
    expect(canonicalizeJson({ z: 1, nested: { b: true, a: false }, a: 2 })).toBe(
      '{"a":2,"nested":{"a":false,"b":true},"z":1}',
    );

    const parsed = parseSourceRecord(record);
    const reordered = parseSourceRecord({
      ...record,
      observedAt: '2026-07-25T18:00:00.000Z',
      payload: { address: { state: 'LA', city: 'New Orleans' }, bedrooms: 3 },
    });
    expect(hashSourceRecord(reordered)).toBe(hashSourceRecord(parsed));
    expect(hashSourceRecord({ ...parsed, sourceRecordKey: 'parcel-456' })).not.toBe(
      hashSourceRecord(parsed),
    );
    expect(canonicalizeJson({ ä: 1, z: 2 })).toBe('{"z":2,"ä":1}');
  });
});
