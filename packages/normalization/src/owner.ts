import type { NormalizedAddress, NormalizedOwner } from './contracts.js';
import { normalizeText } from './text.js';

const companyTokens = /\b(?:LLC|INC|CORP|CORPORATION|COMPANY|CO|LP|LLP|LTD|HOLDINGS)\b/;
const trustTokens = /\b(?:TRUST|TRUSTEE|REVOCABLE|IRREVOCABLE)\b/;
const estateTokens = /\b(?:ESTATE|SUCCESSION)\b/;
const bankTokens = /\b(?:BANK|MORTGAGE|FEDERAL CREDIT UNION|FANNIE MAE|FREDDIE MAC)\b/;
const governmentTokens = /\b(?:CITY OF|COUNTY OF|PARISH OF|STATE OF|UNITED STATES)\b/;
const nonprofitTokens = /\b(?:FOUNDATION|NONPROFIT|CHURCH|MINISTRIES)\b/;

export function normalizeOwner(
  rawName: string,
  mailingAddress: NormalizedAddress | null = null,
): NormalizedOwner {
  const normalizedName = normalizeText(rawName);
  if (!normalizedName) {
    throw new TypeError('Owner name is required');
  }
  const isTrust = trustTokens.test(normalizedName);
  const isEstate = estateTokens.test(normalizedName);
  const isCorporate = companyTokens.test(normalizedName);
  const ownerType = governmentTokens.test(normalizedName)
    ? 'government'
    : bankTokens.test(normalizedName)
      ? 'bank'
      : nonprofitTokens.test(normalizedName)
        ? 'nonprofit'
        : isTrust
          ? 'trust'
          : isEstate
            ? 'estate'
            : isCorporate
              ? 'company'
              : normalizedName.includes(' & ') || normalizedName.includes(' AND ')
                ? 'unknown'
                : 'individual';
  return {
    rawName: rawName.trim(),
    normalizedName,
    displayName: rawName.trim().replace(/\s+/g, ' '),
    ownerType,
    isCorporate,
    isTrust,
    isEstate,
    mailingAddress,
  };
}
