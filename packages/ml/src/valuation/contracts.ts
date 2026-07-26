export interface ComparableCandidate {
  propertyId: string;
  sourceId?: string;
  eventDate: string;
  price: number;
  distanceMiles: number;
  propertyType: string;
  livingAreaSqft: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  yearBuilt: number | null;
}

export interface SubjectProperty {
  propertyId: string;
  asOfDate: string;
  propertyType: string;
  livingAreaSqft: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  yearBuilt: number | null;
}

export interface ComparableAdjustmentPolicy {
  annualMarketAppreciation: number;
  valuePerSqft: number;
  valuePerBedroom: number;
  valuePerBathroom: number;
  maxDistanceMiles: number;
  maxAgeDays: number;
  maxGrossAdjustmentRatio: number;
}

export interface AdjustedComparable {
  propertyId: string;
  sourceId?: string;
  eventDate: string;
  sourcePrice: number;
  adjustedPrice: number;
  similarity: number;
  weight: number;
  grossAdjustment: number;
  netAdjustment: number;
  distanceMiles: number;
  ageDays: number;
  adjustments: Record<string, number>;
}

export interface EstimateResult {
  estimate: number;
  low: number;
  high: number;
  confidence: number;
  comparableCount: number;
  comparables: AdjustedComparable[];
  explanation: Record<string, unknown>;
}

export interface RentalComparable {
  propertyId: string;
  sourceId?: string;
  observedAt: string;
  monthlyRent: number;
  distanceMiles: number;
  propertyType: string;
  livingAreaSqft: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
}

export interface FlipScenario {
  purchasePrice: number;
  arv: number;
  renovationCost: number;
  acquisitionClosingCost: number;
  dispositionCostRate: number;
  holdingCost: number;
  financingCost: number;
  holdingMonths: number;
  cashInvested?: number;
}

export interface FlipReturns {
  totalCostBasis: number;
  netSaleProceeds: number;
  expectedProfit: number;
  roi: number;
  annualizedRoi: number;
  breakEvenSalePrice: number;
  marginOnArv: number;
}

export interface RentalScenario {
  purchasePrice: number;
  monthlyRent: number;
  otherMonthlyIncome?: number;
  vacancyRate: number;
  annualOperatingExpenses: number;
  annualDebtService?: number;
  cashInvested: number;
}

export interface RentalReturns {
  grossScheduledIncome: number;
  effectiveGrossIncome: number;
  netOperatingIncome: number;
  annualCashFlow: number;
  capRate: number;
  cashOnCashReturn: number;
  dscr: number | null;
  breakEvenOccupancy: number;
}

export interface OfferPolicy {
  targetProfit: number;
  targetRoi: number;
  acquisitionClosingCost: number;
  dispositionCostRate: number;
  holdingCost: number;
  financingCost: number;
  riskBufferRate: number;
  minimumConfidence: number;
}

export interface OfferRecommendation {
  maximumAllowableOffer: number;
  recommendedOffer: number;
  confidence: number;
  riskBuffer: number;
  decision: 'pursue' | 'review' | 'decline';
  scenarios: { downside: number; base: number; upside: number };
  explanation: Record<string, number | string>;
}
