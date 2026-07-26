import { z } from 'zod';

export const renovationCategorySchema = z.enum([
  'roof',
  'foundation',
  'kitchen',
  'bathrooms',
  'windows',
  'electrical',
  'hvac',
  'plumbing',
  'flooring',
  'exterior',
  'landscaping',
  'mold',
  'water_damage',
  'structural_concerns',
]);
export type RenovationCategory = z.infer<typeof renovationCategorySchema>;

export const imageViewSchema = z.enum([
  'front_exterior',
  'rear_exterior',
  'roof',
  'kitchen',
  'bathroom',
  'interior',
  'foundation',
  'mechanical',
  'other',
]);

const boundingBoxSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().positive().max(1),
    height: z.number().positive().max(1),
  })
  .refine((box) => box.x + box.width <= 1 && box.y + box.height <= 1, {
    message: 'normalized bounding box exceeds image bounds',
  });

export const visionFindingSchema = z.object({
  category: renovationCategorySchema,
  scopeKey: z.string().trim().min(1).max(100),
  severity: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  quantity: z.number().positive().max(100_000).default(1),
  boundingBox: boundingBoxSchema.optional(),
  evidence: z.string().trim().min(1).max(500).optional(),
});
export type VisionFinding = z.infer<typeof visionFindingSchema>;

export const visionImageResultSchema = z.object({
  imageId: z.string().uuid(),
  view: imageViewSchema,
  qualityScore: z.number().min(0).max(1),
  findings: z.array(visionFindingSchema).max(500),
});
export type VisionImageResult = z.infer<typeof visionImageResultSchema>;

export const visionModelOutputSchema = z.object({
  schemaVersion: z.literal(1),
  modelVersionId: z.string().uuid(),
  image: visionImageResultSchema,
});
export type VisionModelOutput = z.infer<typeof visionModelOutputSchema>;

export interface VisionImageAsset {
  imageId: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
  expectedSha256: string;
  bytes: Uint8Array;
}

export interface RepairCostItem {
  category: RenovationCategory;
  basis: 'finding' | 'sqft' | 'quantity';
  lowUnitCost: number;
  baseUnitCost: number;
  highUnitCost: number;
}

export interface RepairCostCatalog {
  catalogVersion: string;
  stateCode: 'LA' | 'CA';
  effectiveDate: string;
  items: RepairCostItem[];
}

export interface RenovationEstimateInput {
  propertyId: string;
  stateCode: 'LA' | 'CA';
  livingAreaSqft: number;
  images: VisionImageResult[];
  catalog: RepairCostCatalog;
}

export interface RepairBreakdown {
  category: RenovationCategory;
  low: number;
  estimate: number;
  high: number;
  confidence: number;
  severity: number;
  evidenceCount: number;
}

export interface RenovationEstimate {
  propertyId: string;
  estimate: number;
  low: number;
  high: number;
  confidence: number;
  riskLevel: 'low' | 'moderate' | 'high' | 'critical';
  humanReviewRequired: boolean;
  reviewReasons: string[];
  imageCount: number;
  viewCoverage: number;
  breakdown: RepairBreakdown[];
  explanation: Record<string, unknown>;
}
