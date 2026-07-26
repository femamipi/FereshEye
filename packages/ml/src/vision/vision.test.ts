import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { estimateRenovationCost } from './estimator.js';
import { VerifiedVisionRuntime } from './runtime.js';
import type { RepairCostCatalog, VisionImageResult } from './contracts.js';

const catalog: RepairCostCatalog = {
  catalogVersion: 'la-2026.1',
  stateCode: 'LA',
  effectiveDate: '2026-01-01',
  items: [
    {
      category: 'roof',
      basis: 'finding',
      lowUnitCost: 8000,
      baseUnitCost: 12000,
      highUnitCost: 18000,
    },
    {
      category: 'kitchen',
      basis: 'finding',
      lowUnitCost: 10000,
      baseUnitCost: 18000,
      highUnitCost: 30000,
    },
    {
      category: 'water_damage',
      basis: 'quantity',
      lowUnitCost: 500,
      baseUnitCost: 1000,
      highUnitCost: 2000,
    },
    {
      category: 'structural_concerns',
      basis: 'finding',
      lowUnitCost: 10000,
      baseUnitCost: 25000,
      highUnitCost: 60000,
    },
  ],
};

function image(
  imageId: string,
  view: VisionImageResult['view'],
  findings: VisionImageResult['findings'],
): VisionImageResult {
  return { imageId, view, qualityScore: 0.9, findings };
}

describe('computer vision renovation analysis', () => {
  it('verifies image integrity and validates adapter identity and output bounds', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, ...Buffer.from('safe-image-test')]);
    const imageId = randomUUID();
    const modelVersionId = randomUUID();
    const infer = vi.fn().mockResolvedValue({
      schemaVersion: 1,
      modelVersionId,
      image: { imageId, view: 'roof', qualityScore: 0.9, findings: [] },
    });
    const runtime = new VerifiedVisionRuntime({ infer });
    await expect(
      runtime.analyze(
        {
          imageId,
          mimeType: 'image/jpeg',
          width: 100,
          height: 100,
          expectedSha256: createHash('sha256').update(bytes).digest('hex'),
          bytes,
        },
        modelVersionId,
      ),
    ).resolves.toMatchObject({ modelVersionId });
  });

  it('rejects image tampering before invoking the model adapter', async () => {
    const infer = vi.fn();
    const runtime = new VerifiedVisionRuntime({ infer });
    await expect(
      runtime.analyze(
        {
          imageId: randomUUID(),
          mimeType: 'image/jpeg',
          width: 1,
          height: 1,
          expectedSha256: 'a'.repeat(64),
          bytes: Buffer.from([0xff, 0xd8, 0xff, ...Buffer.from('tampered')]),
        },
        randomUUID(),
      ),
    ).rejects.toThrow('integrity');
    expect(infer).not.toHaveBeenCalled();
  });

  it('rejects a MIME signature mismatch before invoking the adapter', async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const infer = vi.fn();
    const runtime = new VerifiedVisionRuntime({ infer });
    await expect(
      runtime.analyze(
        {
          imageId: randomUUID(),
          mimeType: 'image/jpeg',
          width: 1,
          height: 1,
          expectedSha256: createHash('sha256').update(bytes).digest('hex'),
          bytes,
        },
        randomUUID(),
      ),
    ).rejects.toThrow('MIME');
    expect(infer).not.toHaveBeenCalled();
  });

  it('deduplicates the same scope across images and escalates structural risk', () => {
    const roofFinding = {
      category: 'roof' as const,
      scopeKey: 'main_roof',
      severity: 0.7,
      confidence: 0.8,
      quantity: 1,
    };
    const result = estimateRenovationCost({
      propertyId: randomUUID(),
      stateCode: 'LA',
      livingAreaSqft: 1500,
      catalog,
      images: [
        image(randomUUID(), 'roof', [roofFinding]),
        image(randomUUID(), 'front_exterior', [{ ...roofFinding, confidence: 0.7 }]),
        image(randomUUID(), 'foundation', [
          {
            category: 'structural_concerns',
            scopeKey: 'east_wall',
            severity: 0.85,
            confidence: 0.9,
            quantity: 1,
          },
        ]),
      ],
    });
    expect(result.breakdown.find((row) => row.category === 'roof')?.evidenceCount).toBe(2);
    expect(result.riskLevel).toBe('critical');
    expect(result.humanReviewRequired).toBe(true);
    expect(result.reviewReasons).toContain('high_risk_structural_concerns');
    expect(result.high).toBeGreaterThan(result.estimate);
  });

  it('adds an unobserved reserve instead of interpreting sparse no-findings as zero repair', () => {
    const result = estimateRenovationCost({
      propertyId: randomUUID(),
      stateCode: 'LA',
      livingAreaSqft: 1500,
      catalog,
      images: [image(randomUUID(), 'front_exterior', [])],
    });
    expect(result.estimate).toBeGreaterThan(0);
    expect(result.confidence).toBeLessThan(0.5);
    expect(result.reviewReasons).toContain('insufficient_view_coverage');
  });

  it('rejects a missing category cost instead of silently underestimating', () => {
    expect(() =>
      estimateRenovationCost({
        propertyId: randomUUID(),
        stateCode: 'LA',
        livingAreaSqft: 1000,
        catalog,
        images: [
          image(randomUUID(), 'interior', [
            {
              category: 'electrical',
              scopeKey: 'panel',
              severity: 0.5,
              confidence: 0.8,
              quantity: 1,
            },
          ]),
        ],
      }),
    ).toThrow('Missing cost catalog item');
  });
});
