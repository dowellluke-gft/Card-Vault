import { describe, expect, it } from 'vitest';
import { resolveVisionCatalog } from './resolve';
import type { VisionCatalogCard, VisionCatalogPrinting, VisionIdentifyResult } from './types';

function card(partial: Partial<VisionCatalogCard> & Pick<VisionCatalogCard, 'cardId' | 'localId' | 'name' | 'setId'>): VisionCatalogCard {
  return {
    setName: partial.setName ?? partial.setId,
    official: partial.official ?? 100,
    total: partial.total ?? 120,
    image: partial.image,
    abbreviation: partial.abbreviation,
    isPromoSet: partial.isPromoSet,
    ...partial,
  };
}

function vision(partial: Partial<VisionIdentifyResult> & Pick<VisionIdentifyResult, 'name'>): VisionIdentifyResult {
  return {
    nameConfidence: 0.95,
    collectorNumber: null,
    collectorNumberConfidence: 0,
    setTotal: null,
    setTotalConfidence: 0,
    setCode: null,
    setName: null,
    setConfidence: 0,
    setSymbolDescription: null,
    setSymbolConfidence: 0,
    regulationMark: null,
    regulationMarkConfidence: 0,
    language: 'EN',
    languageConfidence: 0.8,
    printing: null,
    printingConfidence: 0,
    collectionIndex: null,
    collectionIndexConfidence: 0,
    ...partial,
  };
}

describe('resolveVisionCatalog', () => {
  it('Weedle: trusts name over a misleading 001/086 fraction from another set', () => {
    const catalog = [
      card({ cardId: 'sv08-1', localId: '001', name: 'Weedle', setId: 'sv08', setName: 'Surging Sparks', official: 191, total: 252, abbreviation: 'SSP' }),
      card({ cardId: 'sv03.5-1', localId: '001', name: 'Bulbasaur', setId: 'sv03.5', setName: '151', official: 165, total: 207, abbreviation: 'MEW' }),
      card({ cardId: 'swsh12.5-1', localId: '001', name: 'Exeggcute', setId: 'swsh12.5', setName: 'Crown Zenith', official: 159, total: 160 }),
      // Same number/total as a different set's card — must not win over Weedle's name.
      card({ cardId: 'other-1', localId: '001', name: 'Caterpie', setId: 'other', official: 86, total: 86 }),
    ];
    const result = resolveVisionCatalog(
      vision({
        name: 'Weedle',
        nameConfidence: 0.97,
        collectorNumber: 1,
        collectorNumberConfidence: 0.55,
        setTotal: 86,
        setTotalConfidence: 0.4,
        setCode: null,
        printing: 'non-holo',
        printingConfidence: 0.7,
      }),
      catalog,
    );

    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches.every((m) => m.card.name === 'Weedle')).toBe(true);
    expect(result.matches.some((m) => m.card.name === 'Caterpie')).toBe(false);
    expect(result.matches.some((m) => m.card.name === 'Bulbasaur')).toBe(false);
    expect(result.matches[0]?.card.cardId).toBe('sv08-1');
  });

  it('30th Celebration Pikachu: uses 052/128 primary, not NN/30 stamp', () => {
    const catalog = [
      card({
        cardId: '30th-052',
        localId: '052',
        name: 'Pikachu',
        setId: '30th',
        setName: '30th Celebration',
        official: 128,
        total: 161,
        abbreviation: '30C',
      }),
      card({
        cardId: '30th-030',
        localId: '030',
        name: 'Pikachu',
        setId: '30th',
        setName: '30th Celebration',
        official: 128,
        total: 161,
        abbreviation: '30C',
      }),
      card({
        cardId: 'cel25-5',
        localId: '5',
        name: 'Pikachu',
        setId: 'cel25',
        setName: 'Celebrations',
        official: 25,
        total: 25,
      }),
    ];

    const result = resolveVisionCatalog(
      vision({
        name: 'Pikachu',
        collectorNumber: 52,
        collectorNumberConfidence: 0.95,
        setTotal: 128,
        setTotalConfidence: 0.95,
        setCode: '30C',
        setName: '30th Celebration',
        setConfidence: 0.9,
        collectionIndex: 30,
        collectionIndexConfidence: 0.9,
        printing: 'holo',
        printingConfidence: 0.8,
      }),
      catalog,
    );

    expect(result.confidentMatch).toBe(true);
    expect(result.matches[0]?.card.cardId).toBe('30th-052');
    expect(result.matches[0]?.numberMatch).toBe(true);
    expect(result.matches[0]?.totalMatch).toBe(true);
    expect(result.matches[0]?.setMatch).toBe(true);
  });

  it('ranks reverse above holo when the model reports reverse', () => {
    const catalog = [
      card({
        cardId: 'sv01-25',
        localId: '025',
        name: 'Pikachu',
        setId: 'sv01',
        setName: 'Scarlet & Violet',
        official: 198,
        total: 258,
        abbreviation: 'SVI',
      }),
    ];
    const printings: Record<string, VisionCatalogPrinting[]> = {
      'sv01-25': [
        { slotKey: 'sv01-25|holo', variantKey: 'holo', variantLabel: 'Holo' },
        { slotKey: 'sv01-25|reverse', variantKey: 'reverse', variantLabel: 'Reverse Holo' },
        { slotKey: 'sv01-25|normal', variantKey: 'normal', variantLabel: 'Normal' },
      ],
    };

    const result = resolveVisionCatalog(
      vision({
        name: 'Pikachu',
        collectorNumber: 25,
        collectorNumberConfidence: 0.9,
        setTotal: 198,
        setTotalConfidence: 0.9,
        setCode: 'SVI',
        setConfidence: 0.85,
        printing: 'reverse',
        printingConfidence: 0.88,
      }),
      catalog,
      printings,
    );

    expect(result.matches[0]?.printing?.variantKey).toBe('reverse');
    const keys = result.matches.map((m) => m.printing?.variantKey);
    expect(keys).toContain('holo');
    expect(keys).toContain('reverse');
    expect(result.matches[0]!.score).toBeGreaterThan(result.matches.find((m) => m.printing?.variantKey === 'holo')!.score);
  });

  it('never offers a card that conflicts with the model name even when number matches', () => {
    const catalog = [
      card({
        cardId: 'sv03.5-25',
        localId: '025',
        name: 'Pikachu',
        setId: 'sv03.5',
        setName: '151',
        official: 165,
        total: 207,
        abbreviation: 'MEW',
      }),
      card({
        cardId: 'sv03.5-26',
        localId: '026',
        name: 'Raichu',
        setId: 'sv03.5',
        setName: '151',
        official: 165,
        total: 207,
        abbreviation: 'MEW',
      }),
    ];

    const result = resolveVisionCatalog(
      vision({
        name: 'Weedle',
        nameConfidence: 0.93,
        collectorNumber: 25,
        collectorNumberConfidence: 0.9,
        setTotal: 165,
        setTotalConfidence: 0.9,
        setCode: 'MEW',
        setConfidence: 0.8,
      }),
      catalog,
    );

    expect(result.matches).toEqual([]);
    expect(result.confidentMatch).toBe(false);
    expect(result.reason).toMatch(/refusing number-only/i);
  });
});
