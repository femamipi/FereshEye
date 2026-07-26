import { describe, expect, it } from 'vitest';
import { clusterQuerySchema, propertySearchQuerySchema } from './contracts.js';

describe('property search contracts', () => {
  it('normalizes bounded filter arrays and numeric query values', () => {
    expect(
      propertySearchQuerySchema.parse({
        stateCode: 'LA',
        propertyTypes: 'single_family, condo',
        minBedrooms: '2',
        limit: '50',
      }),
    ).toMatchObject({
      stateCode: 'LA',
      propertyTypes: ['single_family', 'condo'],
      minBedrooms: 2,
      limit: 50,
    });
  });

  it('rejects inverted, partial, and excessively broad bounds', () => {
    expect(() => propertySearchQuerySchema.parse({ minBedrooms: 5, maxBedrooms: 2 })).toThrow();
    expect(() => propertySearchQuerySchema.parse({ minLatitude: 30 })).toThrow();
    expect(() =>
      propertySearchQuerySchema.parse({
        minLatitude: 30,
        maxLatitude: 36,
        minLongitude: -92,
        maxLongitude: -91,
      }),
    ).toThrow();
  });

  it('bounds clustering requests independently of point-map delivery', () => {
    expect(() =>
      clusterQuerySchema.parse({
        minLatitude: 30,
        maxLatitude: 31,
        minLongitude: -92,
        maxLongitude: -91,
        zoom: 19,
      }),
    ).toThrow();
  });
});
