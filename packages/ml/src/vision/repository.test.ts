import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PostgresVisionRepository } from './repository.js';

describe('PostgresVisionRepository', () => {
  it('serializes model findings as JSON with database field names', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ vision_analysis_id: 'analysis-1' }] });
    const repository = new PostgresVisionRepository({ query } as never);
    const imageId = randomUUID();
    await expect(
      repository.persistAnalysis(
        {
          schemaVersion: 1,
          modelVersionId: randomUUID(),
          image: {
            imageId,
            view: 'roof',
            qualityScore: 0.8,
            findings: [
              {
                category: 'roof',
                scopeKey: 'main',
                severity: 0.7,
                confidence: 0.9,
                quantity: 1,
              },
            ],
          },
        },
        'vision:test',
      ),
    ).resolves.toBe('analysis-1');
    expect(JSON.parse(query.mock.calls[0]![1]![5] as string)).toEqual([
      expect.objectContaining({
        category: 'roof',
        scope_key: 'main',
        severity_score: 0.7,
        confidence_score: 0.9,
      }),
    ]);
  });

  it('serializes estimate evidence arrays as JSON rather than PostgreSQL arrays', async () => {
    const query = vi
      .fn()
      .mockResolvedValue({ rows: [{ vision_renovation_estimate_id: 'estimate-1' }] });
    const repository = new PostgresVisionRepository({ query } as never);
    await repository.persistEstimate(
      {
        propertyId: randomUUID(),
        estimate: 100,
        low: 50,
        high: 200,
        confidence: 0.8,
        riskLevel: 'moderate',
        humanReviewRequired: false,
        reviewReasons: [],
        imageCount: 1,
        viewCoverage: 0.5,
        breakdown: [],
        explanation: {},
      },
      randomUUID(),
      randomUUID(),
      '2026-07-25',
      ['analysis-1'],
      'estimate:test',
    );
    expect(JSON.parse(query.mock.calls[0]![1]![14] as string)).toEqual(['analysis-1']);
  });
});
