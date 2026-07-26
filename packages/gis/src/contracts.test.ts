import { describe, expect, it } from 'vitest';
import {
  coordinateConfidence,
  coordinateEvidenceSchema,
  coordinateSchema,
  viewportSchema,
} from './contracts.js';

describe('GIS contracts', () => {
  it('accepts WGS84 points and rejects invalid axes', () => {
    expect(coordinateSchema.parse({ latitude: 29.9511, longitude: -90.0715 })).toEqual({
      latitude: 29.9511,
      longitude: -90.0715,
    });
    expect(() => coordinateSchema.parse({ latitude: 181, longitude: 29 })).toThrow();
  });

  it('requires complete immutable raw lineage when evidence references a raw record', () => {
    expect(() =>
      coordinateEvidenceSchema.parse({
        coordinate: { latitude: 34.0522, longitude: -118.2437 },
        method: 'source_coordinate',
        confidence: 0.95,
        observedAt: '2026-07-25T00:00:00.000Z',
        dataSourceId: '20000000-0000-4000-8000-000000000001',
        rawRecordId: '30000000-0000-4000-8000-000000000001',
        rawRecordIngestedAt: null,
      }),
    ).toThrow(/partition timestamp/);
  });

  it('bounds and orders map viewports', () => {
    expect(
      viewportSchema.parse({
        west: '-91',
        south: '29',
        east: '-90',
        north: '30',
      }),
    ).toMatchObject({ limit: 250 });
    expect(() => viewportSchema.parse({ west: -130, south: 20, east: -100, north: 40 })).toThrow(
      /one degree/,
    );
    expect(() => viewportSchema.parse({ west: -89, south: 29, east: -91, north: 31 })).toThrow(
      /greater than west/,
    );
  });

  it('applies deterministic confidence ceilings by coordinate method', () => {
    expect(coordinateConfidence('source_coordinate', 1)).toBe(0.98);
    expect(coordinateConfidence('parcel_centroid', null)).toBe(0.9);
    expect(coordinateConfidence('address_geocode', 0.7)).toBe(0.7);
  });
});
