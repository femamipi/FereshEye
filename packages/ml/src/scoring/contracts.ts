export type ScoreCategory =
  | 'location'
  | 'valuation'
  | 'condition'
  | 'distress'
  | 'ownership'
  | 'market'
  | 'rental'
  | 'returns'
  | 'competition'
  | 'hazard'
  | 'property'
  | 'data';

export type NormalizationKind =
  'min_max' | 'inverse_min_max' | 'logistic' | 'inverse_logistic' | 'binary';

export interface ScoreFactorDefinition {
  id: string;
  name: string;
  category: ScoreCategory;
  normalization: NormalizationKind;
  lowerBound: number;
  upperBound: number;
  weight: number;
  missingValue: number;
  staleAfterDays: number;
  critical?: boolean;
}

export interface FactorObservation {
  factorId: string;
  value: number | null;
  confidence: number;
  observedAt: string;
  sourceCount: number;
}

export interface ScoreProfile {
  profileId: string;
  version: number;
  strategy: 'flip' | 'rental' | 'balanced';
  factors: readonly ScoreFactorDefinition[];
  reviewThreshold: number;
  declineThreshold: number;
  minimumConfidence: number;
}

export interface FactorContribution {
  factorId: string;
  category: ScoreCategory;
  rawValue: number | null;
  normalizedValue: number;
  effectiveWeight: number;
  contribution: number;
  confidence: number;
  freshness: number;
  missing: boolean;
}

export interface PropertyScoreResult {
  score: number;
  confidence: number;
  decision: 'pursue' | 'review' | 'decline';
  categoryScores: Record<ScoreCategory, number>;
  contributions: FactorContribution[];
  topPositiveFactors: FactorContribution[];
  topNegativeFactors: FactorContribution[];
  missingFactors: string[];
  staleFactors: string[];
  explanation: Record<string, unknown>;
}

export interface CompetitionInput {
  activeListings: number;
  pendingListings: number;
  medianDaysOnMarket: number;
  saleToListRatio: number;
  investorPurchaseShare: number;
  nearbyFlipCount: number;
  auctionBidderCount: number;
  cashBuyerShare: number;
  observations: number;
}

export interface CompetitionPrediction {
  score: number;
  confidence: number;
  level: 'low' | 'moderate' | 'high' | 'extreme';
  components: Record<string, number>;
}

export interface MarketTrendPoint {
  period: string;
  medianSalePrice: number;
  medianRent: number;
  medianDaysOnMarket: number;
  activeListings: number;
  closedSales: number;
}

export interface MarketTrendPrediction {
  score: number;
  confidence: number;
  direction: 'declining' | 'stable' | 'rising';
  annualPriceGrowth: number;
  annualRentGrowth: number;
  priceMomentum: number;
  volatility: number;
  liquidityTrend: number;
}

export interface RiskSignal {
  category: string;
  probability: number;
  severity: number;
  exposure: number;
  confidence: number;
}

export interface RiskPrediction {
  score: number;
  confidence: number;
  level: 'low' | 'moderate' | 'high' | 'critical';
  categoryScores: Record<string, number>;
  dominantRisks: RiskSignal[];
}
