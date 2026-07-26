export type PropertyType =
  | 'single_family'
  | 'condo'
  | 'townhome'
  | 'duplex'
  | 'triplex'
  | 'fourplex'
  | 'manufactured'
  | 'other';

export interface PropertyResource {
  propertyId: string;
  stateId: string;
  countyId: string;
  parcelId: string | null;
  normalizedAddress: string;
  streetNumber: string | null;
  streetName: string | null;
  unitNumber: string | null;
  city: string | null;
  stateCode: 'LA' | 'CA';
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  propertyType: PropertyType;
  propertySubtype: string | null;
  yearBuilt: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  buildingSqft: number | null;
  livingSqft: number | null;
  lotSqft: number | null;
  currentOwnerId: string | null;
  currentOccupancyStatus: string | null;
  currentLifecycleStage: string;
  dataConfidenceScore: number;
  recordStatus: 'active' | 'archived';
  archivedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface PropertyResponse {
  data: PropertyResource;
}

export interface PropertySearchResource {
  schemaVersion: 1;
  propertyId: string;
  normalizedAddress: string;
  stateCode: 'LA' | 'CA';
  countyName: string;
  city?: string;
  postalCode?: string;
  propertyType: string;
  bedrooms?: number;
  bathrooms?: number;
  buildingSqft?: number;
  lotSqft?: number;
  location?: { lat: number; lon: number };
  lifecycleStage: string;
  dataConfidenceScore: number;
  unifiedScore?: number;
  riskScore?: number;
  marketValue?: number;
  arv?: number;
  rentEstimate?: number;
  updatedAt: string;
}

export interface PropertySearchResponse {
  data: Array<{
    property: PropertySearchResource;
    relevance: number | null;
  }>;
  meta: {
    total: number;
    totalRelation: 'eq' | 'gte';
    limit: number;
    nextCursor: string | null;
    tookMs: number;
  };
}

export interface PropertyClusterResponse {
  data: Array<{
    key: string;
    latitude: number;
    longitude: number;
    propertyCount: number;
    averageScore: number | null;
  }>;
  meta: {
    tookMs: number;
  };
}

export type PropertyTimelineEventType =
  | 'ownership_transfer'
  | 'listing_status'
  | 'listing_price'
  | 'tax_delinquency'
  | 'foreclosure'
  | 'auction'
  | 'legal'
  | 'lifecycle';

export interface PropertyTimelineEvent {
  eventId: string;
  eventType: PropertyTimelineEventType;
  occurredAt: string;
  summary: string;
  details: Record<string, unknown>;
}

export interface PropertyTimelineResponse {
  data: PropertyTimelineEvent[];
  meta: {
    limit: number;
  };
}

export interface OwnerResource {
  ownerId: string;
  normalizedName: string;
  displayName: string | null;
  ownerType: string;
  stateOfResidence: string | null;
  isAbsenteeOwner: boolean | null;
  isCorporateOwner: boolean | null;
  isTrust: boolean | null;
  isEstate: boolean | null;
  portfolioPropertyCount: number | null;
  confidenceScore: number | null;
}

export interface OwnerSearchResponse {
  data: OwnerResource[];
  meta: {
    query: string;
    limit: number;
  };
}

export interface OwnerPortfolioProperty {
  propertyId: string;
  normalizedAddress: string;
  city: string | null;
  stateCode: 'LA' | 'CA';
  postalCode: string | null;
  propertyType: PropertyType;
  recordStatus: 'active' | 'archived';
}

export interface OwnerPortfolioResponse {
  data: OwnerPortfolioProperty[];
  meta: {
    limit: number;
    nextCursor: string | null;
  };
}

export interface ListingResource {
  listingId: string;
  mlsNumber: string | null;
  listingStatus: string;
  propertyType: string | null;
  listPrice: number | null;
  originalListPrice: number | null;
  closePrice: number | null;
  listingDate: string | null;
  pendingDate: string | null;
  closeDate: string | null;
  expirationDate: string | null;
  daysOnMarket: number | null;
  cumulativeDaysOnMarket: number | null;
  brokerageName: string | null;
  sourceUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListingPriceEvent {
  priceHistoryId: string;
  listingId: string;
  changedAt: string;
  previousPrice: number | null;
  newPrice: number;
  changeAmount: number | null;
  changePercent: number | null;
  eventType: string;
}

export interface ListingStatusEvent {
  statusHistoryId: string;
  listingId: string;
  previousStatus: string | null;
  newStatus: string;
  changedAt: string;
}

export interface ListingHistoryResponse {
  data: {
    listings: ListingResource[];
    priceHistory: ListingPriceEvent[];
    statusHistory: ListingStatusEvent[];
  };
  meta: {
    limit: number;
  };
}

export interface TaxAssessmentResource {
  assessmentId: string;
  taxYear: number;
  assessedTotalValue: number | null;
  marketTotalValue: number | null;
  exemptionAmount: number | null;
  exemptionType: string | null;
  status: string | null;
}

export interface TaxBillResource {
  taxBillId: string;
  taxYear: number;
  taxAmount: number | null;
  amountPaid: number | null;
  amountDue: number | null;
  delinquentAmount: number | null;
  dueDate: string | null;
  paidDate: string | null;
  status: string | null;
}

export interface DistressEventResource {
  eventId: string;
  eventType: string;
  status: string | null;
  eventDate: string | null;
  amount: number | null;
  deadline: string | null;
  details: Record<string, unknown>;
}

export interface PropertyDistressResponse {
  data: {
    taxAssessments: TaxAssessmentResource[];
    taxBills: TaxBillResource[];
    taxDelinquencies: DistressEventResource[];
    auctions: DistressEventResource[];
    foreclosures: DistressEventResource[];
    vacancyIndicators: DistressEventResource[];
  };
  meta: {
    limit: number;
  };
}

export interface LegalEventResource {
  eventId: string;
  eventType: string;
  jurisdiction: string | null;
  filingDate: string | null;
  recordingDate: string | null;
  caseNumber: string | null;
  documentNumber: string | null;
  status: string | null;
  confidenceScore: number | null;
}

export interface CodeViolationResource {
  violationId: string;
  jurisdiction: string | null;
  violationNumber: string | null;
  violationType: string;
  description: string | null;
  severity: string | null;
  status: string;
  openedDate: string | null;
  closedDate: string | null;
  fineAmount: number | null;
  lienFlag: boolean | null;
}

export interface ProbateResource {
  probateCaseId: string;
  caseNumber: string | null;
  caseType: string;
  filingDate: string | null;
  status: string | null;
  courtName: string | null;
  sourceUrl: string | null;
  linkType: string;
  confidenceScore: number | null;
}

export interface BankruptcyResource {
  bankruptcyCaseId: string;
  courtDistrict: string | null;
  caseNumber: string | null;
  chapter: string | null;
  filingDate: string | null;
  dischargeDate: string | null;
  dismissalDate: string | null;
  status: string | null;
  linkType: string;
  confidenceScore: number | null;
}

export interface PropertyLegalResponse {
  data: {
    legalEvents: LegalEventResource[];
    codeViolations: CodeViolationResource[];
    probateCases: ProbateResource[];
    bankruptcyCases: BankruptcyResource[];
  };
  meta: {
    limit: number;
  };
}

export interface ImageMetadataResource {
  imageId: string;
  propertyId: string;
  imageType: string;
  imageUri: string;
  thumbnailUri: string | null;
  sourceUrl: string | null;
  capturedAt: string | null;
  uploadedAt: string | null;
  latitude: number | null;
  longitude: number | null;
  widthPx: number | null;
  heightPx: number | null;
  fileSizeBytes: number | null;
  contentHash: string | null;
  licenseType: string | null;
  usageRestrictions: Record<string, unknown> | null;
  imageQualityScore: number | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface DocumentMetadataResource {
  documentId: string;
  propertyId: string;
  documentType: string;
  title: string | null;
  fileUri: string;
  sourceUrl: string | null;
  documentDate: string | null;
  contentHash: string | null;
  licenseType: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ImageMetadataListResponse {
  data: ImageMetadataResource[];
  meta: { limit: number };
}

export interface ImageMetadataResponse {
  data: ImageMetadataResource;
}

export interface DocumentMetadataListResponse {
  data: DocumentMetadataResource[];
  meta: { limit: number };
}

export interface DocumentMetadataResponse {
  data: DocumentMetadataResource;
}

export interface ValuationResource {
  valuationId: string;
  propertyId: string;
  valuationType: string;
  modelVersionId: string | null;
  estimatedValue: number;
  lowValue: number | null;
  highValue: number | null;
  confidenceScore: number | null;
  valuationDate: string;
  explanation: Record<string, unknown> | null;
  featureSnapshotId: string | null;
  createdAt: string;
}

export interface ValuationListResponse {
  data: ValuationResource[];
  meta: { limit: number };
}

export interface UnderwritingScenarioResource {
  scenarioId: string;
  propertyId: string;
  strategy: string;
  scenarioName: string | null;
  purchasePrice: number | null;
  closingCosts: number | null;
  repairCost: number | null;
  arv: number | null;
  rentMonthly: number | null;
  holdingPeriodMonths: number | null;
  financingAmount: number | null;
  interestRate: number | null;
  loanTermMonths: number | null;
  projectedRoi: number | null;
  projectedIrr: number | null;
  projectedNpv: number | null;
  cashOnCashReturn: number | null;
  capRate: number | null;
  dscr: number | null;
  maxAllowableOffer: number | null;
  riskAdjustedReturn: number | null;
  assumptions: Record<string, unknown>;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UnderwritingScenarioResponse {
  data: UnderwritingScenarioResource;
}

export interface UnderwritingScenarioListResponse {
  data: UnderwritingScenarioResource[];
  meta: { limit: number; includeInactive: boolean };
}

export interface RiskFactorResource {
  riskFactorId: string;
  riskCategory: string;
  riskFactor: string;
  severity: string | null;
  confidenceScore: number | null;
  evidence: Record<string, unknown> | null;
  mitigationRecommendation: string | null;
  createdAt: string;
}

export interface RiskAssessmentResource {
  riskAssessmentId: string;
  propertyId: string;
  modelVersionId: string | null;
  overallRiskScore: number;
  marketRiskScore: number | null;
  valuationRiskScore: number | null;
  repairRiskScore: number | null;
  titleRiskScore: number | null;
  legalRiskScore: number | null;
  environmentalRiskScore: number | null;
  climateRiskScore: number | null;
  insuranceRiskScore: number | null;
  liquidityRiskScore: number | null;
  financingRiskScore: number | null;
  dataQualityRiskScore: number | null;
  complianceRiskScore: number | null;
  explanation: Record<string, unknown> | null;
  factors: RiskFactorResource[];
  assessedAt: string;
}

export interface RiskAssessmentResponse {
  data: RiskAssessmentResource;
}

export interface RiskAssessmentListResponse {
  data: RiskAssessmentResource[];
  meta: { limit: number };
}

export interface PropertyScoreResource {
  propertyScoreId: string;
  propertyId: string;
  modelVersionId: string | null;
  scoreProfileId: string | null;
  unifiedScore: number;
  undervaluationScore: number | null;
  distressScore: number | null;
  equityScore: number | null;
  marketMomentumScore: number | null;
  liquidityScore: number | null;
  repairRiskScore: number | null;
  legalRiskScore: number | null;
  environmentalRiskScore: number | null;
  climateRiskScore: number | null;
  dataConfidenceScore: number | null;
  urgencyScore: number | null;
  acquisitionFeasibilityScore: number | null;
  explanation: Record<string, unknown> | null;
  scoredAt: string;
}

export interface PropertyScoreResponse {
  data: PropertyScoreResource;
}

export interface PropertySpatialContextResource {
  propertyId: string;
  coordinate: {
    latitude: number;
    longitude: number;
    method: string | null;
    observedAt: string | null;
  } | null;
  neighborhoods: Array<{
    neighborhoodId: string;
    name: string;
    type: string;
    matchMethod: string;
    confidenceScore: number | null;
    statistics: {
      periodStart: string;
      periodEnd: string;
      medianSalePrice: number | null;
      medianPricePerSqft: number | null;
      salesCount: number | null;
      monthsSupply: number | null;
      medianDaysOnMarket: number | null;
      medianRent: number | null;
      priceGrowthYoy: number | null;
      vacancyRate: number | null;
    } | null;
  }>;
  schools: Array<{
    schoolId: string;
    name: string;
    type: string | null;
    district: string | null;
    schoolYear: string | null;
    distanceMiles: number | null;
    assignmentMethod: string;
    confidenceScore: number | null;
    rating: {
      year: number;
      overall: number | null;
      academic: number | null;
      equity: number | null;
    } | null;
  }>;
  crime: {
    periodStart: string;
    periodEnd: string;
    radiusMiles: number;
    totalIncidents: number;
    violentIncidents: number;
    propertyIncidents: number;
    crimeIndex: number;
    countyPercentile: number | null;
  } | null;
  flood: {
    zoneCode: string | null;
    specialFloodHazardArea: boolean | null;
    annualProbability: number | null;
    riskScore: number | null;
    effectiveDate: string | null;
  } | null;
  hazards: Array<{
    type: string;
    severity: string | null;
    exposureScore: number | null;
    distanceMiles: number | null;
    intersects: boolean;
  }>;
  environmentalRisks: Array<{
    type: string;
    distanceMiles: number | null;
    riskScore: number | null;
    severity: string | null;
    evidence: Record<string, unknown> | null;
  }>;
}

export interface PropertySpatialContextResponse {
  data: PropertySpatialContextResource;
}

export interface PropertyMapFeature {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
  properties: {
    propertyId: string;
    normalizedAddress: string;
    stateCode: 'LA' | 'CA';
    propertyType: PropertyType;
    unifiedScore: number | null;
  };
}

export interface PropertyMapResponse {
  data: {
    type: 'FeatureCollection';
    features: PropertyMapFeature[];
  };
  meta: {
    limit: number;
    nextCursor: string | null;
  };
}

export interface AlertResource {
  alertId: string;
  propertyId: string;
  leadId: string | null;
  status: 'unread' | 'read' | 'dismissed';
  severity: 'medium' | 'high' | 'critical';
  score: number;
  confidenceScore: number;
  title: string;
  reason: Record<string, unknown>;
  createdAt: string;
  version: number;
}

export interface AlertSubscriptionResource {
  alertSubscriptionId: string;
  channel: 'in_app' | 'email' | 'webhook';
  destinationRef: string | null;
  minimumSeverity: 'medium' | 'high' | 'critical';
  enabled: boolean;
  updatedAt: string;
}

export interface LeadResource {
  leadId: string;
  propertyId: string;
  assignedToUserId: string | null;
  status: 'new' | 'qualified' | 'under_review' | 'converted' | 'dismissed';
  priority: 'low' | 'medium' | 'high' | 'critical' | null;
  currentScore: number | null;
  confidenceScore: number | null;
  sourceReason: string | null;
  discoveredAt: string;
  updatedAt: string;
  version: number;
}

export interface DealResource {
  dealId: string;
  leadId: string;
  propertyId: string;
  stage:
    | 'underwriting'
    | 'due_diligence'
    | 'offer_preparation'
    | 'offer_submitted'
    | 'under_contract'
    | 'closing'
    | 'acquired'
    | 'lost'
    | 'withdrawn';
  targetOfferPrice: number | null;
  approvedOfferPrice: number | null;
  submittedOfferPrice: number | null;
  acceptedPrice: number | null;
  acquisitionStatus: string | null;
  ownerUserId: string | null;
  updatedAt: string;
  version: number;
}

export interface WorkflowTaskResource {
  taskId: string;
  dealId: string | null;
  propertyId: string | null;
  assignedToUserId: string | null;
  taskType: string | null;
  title: string;
  description: string | null;
  status: 'open' | 'in_progress' | 'blocked' | 'completed' | 'cancelled';
  priority: 'low' | 'medium' | 'high' | 'critical' | null;
  dueAt: string | null;
  completedAt: string | null;
  version: number;
}

export interface InvestmentReviewCaseResource {
  reviewCaseId: string;
  propertyId: string;
  leadId: string | null;
  reviewType: 'investment_score' | 'renovation' | 'identity' | 'risk' | 'offer';
  status: 'open' | 'in_review' | 'approved' | 'rejected' | 'inspection_required' | 'cancelled';
  priority: 'low' | 'medium' | 'high' | 'critical';
  assignedToUserId: string | null;
  evidence: Record<string, unknown>;
  decisionNotes: string | null;
  decidedByUserId: string | null;
  decidedAt: string | null;
  dueAt: string | null;
  version: number;
}

export interface WorkflowCollectionResponse<T> {
  data: T[];
  meta: { limit: number };
}

export interface WorkflowItemResponse<T> {
  data: T;
}

export interface AcquisitionSummaryResource {
  generatedAt: string;
  alerts: {
    total: number;
    unread: number;
    critical: number;
  };
  leads: {
    total: number;
    new: number;
    qualified: number;
    converted: number;
    dismissed: number;
  };
  deals: {
    total: number;
    active: number;
    acquired: number;
    lost: number;
    withdrawn: number;
    activeTargetOfferTotal: number;
    acquiredPriceTotal: number;
  };
  tasks: {
    open: number;
    blocked: number;
    overdue: number;
  };
  reviews: {
    open: number;
    critical: number;
  };
  conversionRate: number | null;
  winRate: number | null;
}

export interface AcquisitionSummaryResponse {
  data: AcquisitionSummaryResource;
}

export interface OpportunityExportResource {
  leadId: string;
  propertyId: string;
  normalizedAddress: string;
  city: string | null;
  stateCode: 'LA' | 'CA';
  postalCode: string | null;
  propertyType: PropertyType;
  leadStatus: LeadResource['status'];
  priority: LeadResource['priority'];
  score: number | null;
  confidenceScore: number | null;
  discoveredAt: string;
  dealStage: DealResource['stage'] | null;
  targetOfferPrice: number | null;
}

export interface DealExportResource {
  dealId: string;
  leadId: string;
  propertyId: string;
  normalizedAddress: string;
  city: string | null;
  stateCode: 'LA' | 'CA';
  dealStage: DealResource['stage'];
  targetOfferPrice: number | null;
  approvedOfferPrice: number | null;
  submittedOfferPrice: number | null;
  acceptedPrice: number | null;
  acquisitionStatus: string | null;
  ownerUserId: string | null;
  updatedAt: string;
}

export interface ExportPage<T> {
  items: T[];
  nextCursor: string | null;
}
