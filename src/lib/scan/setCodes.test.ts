import { describe, expect, it } from 'vitest';
import { isPlausibleSetCode, isPromoSetCode, setIdsForCode } from './setCodes';

describe('setCodes', () => {
  it('maps printed abbreviations to TCGdex set ids', () => {
    expect(setIdsForCode('SVI')).toEqual(['sv01']);
    expect(setIdsForCode('MEW')).toEqual(['sv03.5']);
    expect(setIdsForCode('MEP')).toEqual(['mep']);
    expect(setIdsForCode('POR')).toEqual(['me03']);
    expect(setIdsForCode('SVP')).toEqual(['svp']);
  });

  it('recognizes promo prefixes and plausible codes', () => {
    expect(isPromoSetCode('MEP')).toBe(true);
    expect(isPromoSetCode('SVI')).toBe(false);
    expect(isPlausibleSetCode('PAL')).toBe(true);
    expect(isPlausibleSetCode('30C')).toBe(true);
    expect(isPlausibleSetCode('X')).toBe(false);
  });
});
