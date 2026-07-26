import { normalizeText } from './text.js';

export function normalizeParcelNumber(value: string): string {
  const normalized = normalizeText(value).replaceAll(/[^A-Z0-9]/g, '');
  if (normalized.length < 3 || normalized.length > 40) {
    throw new RangeError('Parcel number must contain between 3 and 40 alphanumeric characters');
  }
  return normalized;
}

export function parcelResolutionKey(countyFips: string, apn: string): string {
  if (!/^\d{5}$/.test(countyFips)) {
    throw new TypeError('County FIPS must contain exactly five digits');
  }
  return `${countyFips}:${normalizeParcelNumber(apn)}`;
}
