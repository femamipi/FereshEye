import type { FlipReturns, FlipScenario, RentalReturns, RentalScenario } from './contracts.js';
import { assertNonNegative, assertRate, roundCurrency } from './math.js';

export function calculateFlipReturns(input: FlipScenario): FlipReturns {
  for (const [name, value] of Object.entries(input)) {
    if (name !== 'dispositionCostRate' && value !== undefined) assertNonNegative(name, value);
  }
  assertRate('dispositionCostRate', input.dispositionCostRate);
  if (input.holdingMonths <= 0) throw new Error('holdingMonths must be greater than zero');
  const totalCostBasis =
    input.purchasePrice +
    input.renovationCost +
    input.acquisitionClosingCost +
    input.holdingCost +
    input.financingCost;
  const netSaleProceeds = input.arv * (1 - input.dispositionCostRate);
  const expectedProfit = netSaleProceeds - totalCostBasis;
  const cashInvested = input.cashInvested ?? totalCostBasis;
  if (cashInvested <= 0 || input.arv <= 0) {
    throw new Error('cashInvested and arv must be greater than zero');
  }
  const roi = expectedProfit / cashInvested;
  const annualizedRoi = roi <= -1 ? -1 : Math.pow(1 + roi, 12 / input.holdingMonths) - 1;

  return {
    totalCostBasis: roundCurrency(totalCostBasis),
    netSaleProceeds: roundCurrency(netSaleProceeds),
    expectedProfit: roundCurrency(expectedProfit),
    roi,
    annualizedRoi,
    breakEvenSalePrice: roundCurrency(totalCostBasis / (1 - input.dispositionCostRate)),
    marginOnArv: expectedProfit / input.arv,
  };
}

export function calculateRentalReturns(input: RentalScenario): RentalReturns {
  for (const [name, value] of Object.entries(input)) {
    if (name !== 'vacancyRate' && value !== undefined) assertNonNegative(name, value);
  }
  assertRate('vacancyRate', input.vacancyRate);
  if (input.purchasePrice <= 0 || input.cashInvested <= 0) {
    throw new Error('purchasePrice and cashInvested must be greater than zero');
  }
  const grossScheduledIncome = (input.monthlyRent + (input.otherMonthlyIncome ?? 0)) * 12;
  const effectiveGrossIncome = grossScheduledIncome * (1 - input.vacancyRate);
  const netOperatingIncome = effectiveGrossIncome - input.annualOperatingExpenses;
  const annualDebtService = input.annualDebtService ?? 0;
  const annualCashFlow = netOperatingIncome - annualDebtService;
  const breakEvenOccupancy =
    grossScheduledIncome === 0
      ? 1
      : Math.min(1, (input.annualOperatingExpenses + annualDebtService) / grossScheduledIncome);

  return {
    grossScheduledIncome: roundCurrency(grossScheduledIncome),
    effectiveGrossIncome: roundCurrency(effectiveGrossIncome),
    netOperatingIncome: roundCurrency(netOperatingIncome),
    annualCashFlow: roundCurrency(annualCashFlow),
    capRate: netOperatingIncome / input.purchasePrice,
    cashOnCashReturn: annualCashFlow / input.cashInvested,
    dscr: annualDebtService > 0 ? netOperatingIncome / annualDebtService : null,
    breakEvenOccupancy,
  };
}
