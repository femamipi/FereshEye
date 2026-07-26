import type { EstimateResult, OfferPolicy, OfferRecommendation } from './contracts.js';
import { assertNonNegative, assertRate, clamp, roundCurrency } from './math.js';

export function recommendFlipOffer(
  arv: EstimateResult,
  renovationCost: EstimateResult,
  policy: OfferPolicy,
): OfferRecommendation {
  for (const [name, value] of Object.entries(policy)) {
    if (name !== 'dispositionCostRate' && name !== 'riskBufferRate' && name !== 'minimumConfidence')
      assertNonNegative(name, value);
  }
  assertRate('dispositionCostRate', policy.dispositionCostRate);
  assertRate('riskBufferRate', policy.riskBufferRate);
  assertRate('minimumConfidence', policy.minimumConfidence);
  const confidence = clamp(Math.min(arv.confidence, renovationCost.confidence));
  const uncertainty =
    Math.max(0, arv.estimate - arv.low) +
    Math.max(0, renovationCost.high - renovationCost.estimate);
  const riskBuffer =
    uncertainty +
    (arv.estimate + renovationCost.estimate) * policy.riskBufferRate * (1 - confidence);
  const fixedCosts =
    policy.targetProfit + policy.acquisitionClosingCost + policy.holdingCost + policy.financingCost;
  const targetProfitOffer =
    arv.estimate * (1 - policy.dispositionCostRate) - renovationCost.estimate - fixedCosts;
  const basisExcludingPurchase =
    renovationCost.estimate +
    policy.acquisitionClosingCost +
    policy.holdingCost +
    policy.financingCost;
  const targetRoiOffer =
    (arv.estimate * (1 - policy.dispositionCostRate) -
      basisExcludingPurchase * (1 + policy.targetRoi)) /
    (1 + policy.targetRoi);
  const maximumAllowableOffer = Math.min(targetProfitOffer, targetRoiOffer);
  const recommendedOffer = maximumAllowableOffer - riskBuffer;
  const downside = arv.low * (1 - policy.dispositionCostRate) - renovationCost.high - fixedCosts;
  const upside = arv.high * (1 - policy.dispositionCostRate) - renovationCost.low - fixedCosts;
  const decision =
    recommendedOffer <= 0
      ? 'decline'
      : confidence >= policy.minimumConfidence
        ? 'pursue'
        : 'review';

  return {
    maximumAllowableOffer: roundCurrency(Math.max(0, maximumAllowableOffer)),
    recommendedOffer: roundCurrency(Math.max(0, recommendedOffer)),
    confidence,
    riskBuffer: roundCurrency(riskBuffer),
    decision,
    scenarios: {
      downside: roundCurrency(Math.max(0, downside)),
      base: roundCurrency(Math.max(0, recommendedOffer)),
      upside: roundCurrency(Math.max(0, upside)),
    },
    explanation: {
      method: 'risk_adjusted_target_profit',
      targetProfit: policy.targetProfit,
      targetRoi: policy.targetRoi,
      bindingConstraint: targetProfitOffer <= targetRoiOffer ? 'target_profit' : 'target_roi',
      uncertainty,
      dispositionCostRate: policy.dispositionCostRate,
    },
  };
}
