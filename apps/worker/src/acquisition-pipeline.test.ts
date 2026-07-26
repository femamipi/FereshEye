import { describe, expect, it, vi } from 'vitest';
import {
  createAutonomousAcquisitionPipeline,
  createAcquisitionIntelligencePipeline,
  createAcquisitionNormalizationPipeline,
} from './acquisition-pipeline.js';

const request = {
  dataSourceId: '20000000-0000-4000-8000-000000000001',
  orchestrationJobId: '30000000-0000-4000-8000-000000000001',
  orchestrationAttemptId: '40000000-0000-4000-8000-000000000001',
} as never;
const acquisitionResult = {
  ingestionJobId: '50000000-0000-4000-8000-000000000001',
} as never;
const normalizedResult = {
  normalizationRunId: '60000000-0000-4000-8000-000000000001',
  status: 'partial',
  recordsRead: 2,
  recordsMatched: 1,
  recordsCreated: 0,
  recordsReview: 0,
  recordsFailed: 1,
} as const;
const spatialResult = {
  spatialEnrichmentRunId: '70000000-0000-4000-8000-000000000001',
  status: 'succeeded',
  asOfDate: '2026-07-25',
  propertiesRead: 1,
  coordinatesUpdated: 1,
  neighborhoodsAssigned: 1,
  schoolsAssigned: 1,
  crimeStatisticsUpdated: 1,
  floodRisksUpdated: 1,
  hazardExposuresUpdated: 1,
  environmentalRisksUpdated: 1,
} as const;

describe('acquisition normalization pipeline', () => {
  it('does not complete acquisition delivery before normalization finishes', async () => {
    const order: string[] = [];
    const acquisition = {
      run: vi.fn(async () => {
        order.push('acquired');
        return acquisitionResult;
      }),
    };
    const normalization = {
      run: vi.fn(async () => {
        order.push('normalized');
        return normalizedResult;
      }),
    };
    const observed = vi.fn(() => order.push('observed'));
    const pipeline = createAcquisitionNormalizationPipeline(acquisition, normalization, observed);

    await expect(pipeline.run(request)).resolves.toBe(acquisitionResult);
    expect(order).toEqual(['acquired', 'normalized', 'observed']);
    expect(observed).toHaveBeenCalledWith(normalizedResult);
  });

  it('propagates fatal normalization errors to durable failure handling', async () => {
    const pipeline = createAcquisitionNormalizationPipeline(
      { run: vi.fn().mockResolvedValue(acquisitionResult) },
      { run: vi.fn().mockRejectedValue(new Error('profile invalid')) },
    );

    await expect(pipeline.run(request)).rejects.toThrow('profile invalid');
  });

  it('waits for spatial enrichment before completing durable delivery', async () => {
    const order: string[] = [];
    const pipeline = createAcquisitionIntelligencePipeline(
      {
        run: vi.fn(async () => {
          order.push('acquired');
          return acquisitionResult;
        }),
      },
      {
        run: vi.fn(async () => {
          order.push('normalized');
          return normalizedResult;
        }),
      },
      {
        run: vi.fn(async () => {
          order.push('spatial');
          return spatialResult;
        }),
      },
      () => order.push('normalization_observed'),
      () => order.push('spatial_observed'),
    );

    await expect(pipeline.run(request)).resolves.toBe(acquisitionResult);
    expect(order).toEqual([
      'acquired',
      'normalized',
      'normalization_observed',
      'spatial',
      'spatial_observed',
    ]);
  });

  it('propagates spatial failures to durable orchestration retry handling', async () => {
    const pipeline = createAcquisitionIntelligencePipeline(
      { run: vi.fn().mockResolvedValue(acquisitionResult) },
      { run: vi.fn().mockResolvedValue(normalizedResult) },
      { run: vi.fn().mockRejectedValue(new Error('spatial lease lost')) },
    );

    await expect(pipeline.run(request)).rejects.toThrow('spatial lease lost');
  });

  it('does not replay durable work when observation callbacks throw', async () => {
    const pipeline = createAcquisitionIntelligencePipeline(
      { run: vi.fn().mockResolvedValue(acquisitionResult) },
      { run: vi.fn().mockResolvedValue(normalizedResult) },
      { run: vi.fn().mockResolvedValue(spatialResult) },
      () => {
        throw new Error('normalization logger unavailable');
      },
      () => {
        throw new Error('spatial logger unavailable');
      },
    );

    await expect(pipeline.run(request)).resolves.toBe(acquisitionResult);
  });

  it('completes delivery only after the autonomous intelligence cycle', async () => {
    const order: string[] = [];
    const pipeline = createAutonomousAcquisitionPipeline(
      { run: vi.fn(async () => (order.push('acquired'), acquisitionResult)) },
      { run: vi.fn(async () => (order.push('normalized'), normalizedResult)) },
      { run: vi.fn(async () => (order.push('spatial'), spatialResult)) },
      { run: vi.fn(async () => (order.push('agent'), { status: 'succeeded' })) },
      undefined,
      undefined,
      () => order.push('observed'),
    );
    await expect(pipeline.run(request)).resolves.toBe(acquisitionResult);
    expect(order).toEqual(['acquired', 'normalized', 'spatial', 'agent', 'observed']);
  });
});
