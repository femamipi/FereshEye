import type { NormalizedAddress, SupportedState } from './contracts.js';
import { normalizeText } from './text.js';

const suffixes = new Map([
  ['STREET', 'ST'],
  ['ST', 'ST'],
  ['AVENUE', 'AVE'],
  ['AVE', 'AVE'],
  ['ROAD', 'RD'],
  ['RD', 'RD'],
  ['BOULEVARD', 'BLVD'],
  ['BLVD', 'BLVD'],
  ['DRIVE', 'DR'],
  ['DR', 'DR'],
  ['LANE', 'LN'],
  ['LN', 'LN'],
  ['COURT', 'CT'],
  ['CT', 'CT'],
  ['HIGHWAY', 'HWY'],
  ['HWY', 'HWY'],
  ['PARKWAY', 'PKWY'],
  ['PKWY', 'PKWY'],
  ['PLACE', 'PL'],
  ['PL', 'PL'],
  ['TERRACE', 'TER'],
  ['TER', 'TER'],
  ['CIRCLE', 'CIR'],
  ['CIR', 'CIR'],
]);
const directions = new Map([
  ['NORTH', 'N'],
  ['SOUTH', 'S'],
  ['EAST', 'E'],
  ['WEST', 'W'],
  ['NORTHEAST', 'NE'],
  ['NORTHWEST', 'NW'],
  ['SOUTHEAST', 'SE'],
  ['SOUTHWEST', 'SW'],
]);
const unitPattern = /\s+(?:APT|APARTMENT|UNIT|SUITE|STE|#)\s*([A-Z0-9-]+)$/;

export interface AddressInput {
  raw: string;
  city?: string | null;
  stateCode: SupportedState;
  postalCode?: string | null;
  unitNumber?: string | null;
}

export function normalizeAddress(input: AddressInput): NormalizedAddress {
  const rawNormalized = normalizeText(input.raw);
  const embeddedUnit = rawNormalized.match(unitPattern);
  const unitNumber = normalizeText(input.unitNumber ?? embeddedUnit?.[1] ?? '') || null;
  const streetOnly = embeddedUnit
    ? rawNormalized.slice(0, embeddedUnit.index).trim()
    : rawNormalized;
  const tokens = streetOnly.split(' ').filter(Boolean);
  const streetNumber = tokens[0]?.match(/^\d+[A-Z]?(?:-\d+)?$/)?.[0] ?? null;
  const body = streetNumber ? tokens.slice(1) : tokens;
  const directionToken = body[0] ?? '';
  const streetDirection =
    directions.get(directionToken) ??
    (['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW'].includes(directionToken) ? directionToken : null);
  if (streetDirection) {
    body.shift();
  }
  const suffixToken = body.at(-1) ?? '';
  const streetSuffix = suffixes.get(suffixToken) ?? null;
  if (streetSuffix) {
    body.pop();
  }
  const streetName = body.join(' ') || null;
  const city = input.city ? normalizeText(input.city) : null;
  const postalMatch = input.postalCode?.match(/^(\d{5})(?:-\d{4})?$/);
  const plus4Match = input.postalCode?.match(/^\d{5}-(\d{4})$/);
  const components = [
    streetNumber,
    streetDirection,
    streetName,
    streetSuffix,
    unitNumber ? `UNIT ${unitNumber}` : null,
    city,
    input.stateCode,
    postalMatch?.[1] ?? null,
  ].filter((value): value is string => Boolean(value));

  return {
    raw: input.raw.trim(),
    normalized: components.join(' '),
    streetNumber,
    streetDirection,
    streetName,
    streetSuffix,
    unitNumber,
    city,
    stateCode: input.stateCode,
    postalCode: postalMatch?.[1] ?? null,
    plus4: plus4Match?.[1] ?? null,
  };
}
