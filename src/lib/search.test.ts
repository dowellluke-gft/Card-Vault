import { describe, expect, it } from 'vitest';
import {
  localIdNumber,
  normalizeCardNumber,
  normalizeText,
  parseCardNumberQuery,
  rankCards,
  rankGlobal,
  rankSealed,
  scoreCard,
  scoreSealed,
} from './search';

describe('normalizeText / card numbers', () => {
  it('is case and diacritics insensitive', () => {
    expect(normalizeText('Pokémon')).toBe('pokemon');
    expect(normalizeText('Électricité')).toBe('electricite');
    expect(normalizeText('  PIKachu ')).toBe('pikachu');
  });

  it('normalizes card numbers', () => {
    expect(normalizeCardNumber('#148')).toBe('148');
    expect(normalizeCardNumber('0148')).toBe('148');
    expect(normalizeCardNumber('148')).toBe('148');
  });

  it('parses 148, #148, and 148/191', () => {
    expect(parseCardNumberQuery('148')).toEqual({ number: '148', raw: '148', isNumberQuery: true });
    expect(parseCardNumberQuery('#148')).toEqual({ number: '148', raw: '148', isNumberQuery: true });
    expect(parseCardNumberQuery('148/191')).toEqual({
      number: '148',
      total: '191',
      raw: '148/191',
      isNumberQuery: true,
    });
    expect(parseCardNumberQuery('Pikachu').isNumberQuery).toBe(false);
  });

  it('extracts the number part of a local id', () => {
    expect(localIdNumber('148/191')).toBe('148');
    expect(localIdNumber('0148')).toBe('148');
    expect(localIdNumber('TG01')).toBe('tg01');
  });
});

describe('scoreCard / rankCards', () => {
  const cards = [
    {
      key: 'a|n',
      name: 'Pikachu',
      localId: '025',
      rarity: 'Common',
      variantLabel: 'Normal',
      setName: 'Base Set',
    },
    {
      key: 'b|r',
      name: 'Mew',
      localId: '148/191',
      rarity: 'Illustration Rare',
      variantLabel: 'Reverse Holo',
      setName: 'Surging Sparks',
    },
    {
      key: 'c|n',
      name: 'Mewtwo',
      localId: '150',
      rarity: 'Rare Holo',
      variantLabel: 'Holo',
      setName: 'Base Set',
    },
    {
      key: 'd|n',
      name: 'Flamigo',
      localId: '148',
      rarity: 'Common',
      variantLabel: 'Normal',
      setName: 'Paldea Evolved',
    },
  ];

  it('matches names ignoring case and diacritics', () => {
    const hit = scoreCard('pikáchu', cards[0]);
    expect(hit?.fields).toContain('name');
    expect(hit!.score).toBeGreaterThan(0);
  });

  it('matches card numbers as 148, #148, or 148/191', () => {
    for (const q of ['148', '#148', '148/191']) {
      const ranked = rankCards(q, cards);
      expect(ranked.some((h) => h.item.key === 'b|r')).toBe(true);
      expect(ranked.some((h) => h.item.key === 'd|n')).toBe(true);
      expect(ranked.find((h) => h.item.key === 'b|r')!.fields).toContain('number');
    }
  });

  it('ranks exact number+total above a same-number different card when querying 148/191', () => {
    const ranked = rankCards('148/191', cards);
    expect(ranked[0].item.key).toBe('b|r');
  });

  it('matches rarity and variant text', () => {
    expect(rankCards('illustration rare', cards).map((h) => h.item.key)).toContain('b|r');
    expect(rankCards('reverse', cards).map((h) => h.item.key)).toContain('b|r');
  });

  it('returns empty for blank queries and non-matches', () => {
    expect(rankCards('   ', cards)).toEqual([]);
    expect(rankCards('zzzz-not-a-card', cards)).toEqual([]);
  });
});

describe('scoreSealed / rankSealed', () => {
  const products = [
    {
      id: '1',
      name: 'Surging Sparks Elite Trainer Box',
      kind: 'Boxes & bundles',
      setName: 'Surging Sparks',
      setId: 'sv08',
    },
    {
      id: '2',
      name: 'Surging Sparks Booster Pack',
      kind: 'Packs & blisters',
      setName: 'Surging Sparks',
      setId: 'sv08',
    },
    {
      id: '3',
      name: 'Prismatic Evolutions Booster Bundle',
      kind: 'Boxes & bundles',
      setName: 'Prismatic Evolutions',
      setId: 'sv08.5',
    },
  ];

  it('matches by name, kind, and set', () => {
    expect(scoreSealed('elite trainer', products[0])?.fields).toContain('name');
    expect(rankSealed('packs', products).every((h) => h.fields.includes('kind') || h.item.kind.includes('Pack'))).toBe(true);
    expect(rankSealed('prismatic', products).map((h) => h.item.id)).toEqual(['3']);
  });

  it('is case/diacritics insensitive for sealed names', () => {
    expect(scoreSealed('SURGING', products[0])?.score).toBeGreaterThan(0);
  });
});

describe('rankGlobal', () => {
  it('merges cards, sealed, and sets by score', () => {
    const hits = rankGlobal('surging', {
      cards: [
        {
          key: 'x|n',
          name: 'Pikachu',
          localId: '1',
          rarity: 'Common',
          variantLabel: 'Normal',
          setId: 'sv08',
          setName: 'Surging Sparks',
        },
      ],
      sealed: [
        {
          id: '9',
          name: 'Surging Sparks ETB',
          kind: 'Boxes & bundles',
          setId: 'sv08',
          setName: 'Surging Sparks',
        },
      ],
      sets: [{ id: 'sv08', name: 'Surging Sparks', seriesName: 'Scarlet & Violet' }],
    });
    expect(hits.some((h) => h.kind === 'set')).toBe(true);
    expect(hits.some((h) => h.kind === 'sealed')).toBe(true);
    expect(hits.some((h) => h.kind === 'card')).toBe(true);
  });
});
