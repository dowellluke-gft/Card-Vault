import { describe, expect, it } from 'vitest';
import { canAutoAdd, nameSimilarity, preferredVariant, rankMatches, type MatchCard } from './match';
import type { ParsedCardText } from './parseOcr';

function card(partial: Partial<MatchCard> & Pick<MatchCard, 'cardId' | 'localId' | 'name' | 'setId'>): MatchCard {
  return {
    setName: partial.setId,
    official: 86,
    total: 100,
    ...partial,
  };
}

function parsed(partial: Partial<ParsedCardText>): ParsedCardText {
  return {
    number: null,
    prefix: '',
    total: null,
    name: null,
    setCode: '',
    regulationMark: '',
    isPromo: false,
    collectionIndex: null,
    hasHardFraction: partial.number != null && partial.total != null ? true : undefined,
    rawNumber: '',
    rawName: '',
    ...partial,
  };
}

describe('rankMatches', () => {
  const cards: MatchCard[] = [
    card({ setId: 'sv6.5', setName: 'Shrouded Fable', cardId: 'fen', localId: '011', name: 'Fennekin', official: 86 }),
    card({ setId: 'sv6.5', setName: 'Shrouded Fable', cardId: 'bra', localId: '012', name: 'Braixen', official: 86 }),
    card({ setId: 'other86', setName: 'Other 86', cardId: 'oth', localId: '011', name: 'Snubbull', official: 86 }),
    card({ setId: 'sv3.5', setName: '151', cardId: 'pika', localId: '025', name: 'Pikachu', official: 165 }),
    card({ setId: 'tg', setName: 'Trainer Gallery', cardId: 'dusk', localId: 'TG11', name: 'Duskull', official: 30 }),
  ];

  it('picks the card whose name agrees with the printed number and set size', () => {
    const { matches, confidence } = rankMatches(parsed({ number: 11, total: 86, name: 'Fennekin' }), cards);
    expect(matches[0].card.cardId).toBe('fen');
    expect(matches[0].numberMatch).toBe(true);
    expect(matches[0].totalMatch).toBe(true);
    expect(confidence).toBe('high');
    expect(matches.some((m) => m.card.cardId === 'pika')).toBe(false);
    expect(matches.some((m) => m.card.cardId === 'bra')).toBe(false);
  });

  it('keeps a weak name as a confirmable candidate and never marks it high', () => {
    const { matches, confidence } = rankMatches(parsed({ number: 11, total: 86, name: 'Glare' }), cards);
    expect(matches[0].numberMatch).toBe(true);
    expect(matches.length).toBeGreaterThan(0);
    expect(confidence).not.toBe('high');
  });

  it('keeps a clear name even when the OCR set total looks wrong (soft numbers)', () => {
    const { matches } = rankMatches(parsed({ number: 11, total: 165, name: 'Fennekin' }), cards);
    expect(matches.some((m) => m.card.cardId === 'fen')).toBe(true);
  });

  it('ranks a short typed name like Pika as a confirmable candidate', () => {
    const { matches } = rankMatches(parsed({ name: 'Pika' }), cards);
    expect(matches[0]?.card.cardId).toBe('pika');
  });

  it('uses the letter prefix so TG11 is not the main-set 11', () => {
    const { matches } = rankMatches(parsed({ number: 11, prefix: 'TG', total: 30, name: 'Duskull' }), cards);
    expect(matches[0].card.cardId).toBe('dusk');
  });

  it('ignores a scrap the reader stuck on the name', () => {
    const { matches, confidence } = rankMatches(parsed({ number: 25, total: 165, name: 'Pikachu uO' }), [
      card({ setId: 'sv03.5', setName: '151', cardId: 'pika', localId: '025', name: 'Pikachu', official: 165 }),
      card({ setId: 'sv03.5', setName: '151', cardId: 'other', localId: '024', name: 'Pikachu', official: 165 }),
    ]);
    expect(matches[0].card.cardId).toBe('pika');
    expect(confidence).toBe('high');
  });

  it('treats accent-insensitive names as the same card', () => {
    expect(nameSimilarity('Flabébé', 'Flabebe')).toBe(1);
    const { matches, confidence } = rankMatches(
      parsed({ number: 8, total: 86, name: 'Flabebe' }),
      [card({ setId: 'sv6.5', cardId: 'fla', localId: '008', name: 'Flabébé' })],
    );
    expect(matches[0].nameScore).toBe(1);
    expect(confidence).toBe('high');
  });

  it('never auto-adds, including a high-confidence read', () => {
    expect(canAutoAdd('high')).toBe(false);
    expect(canAutoAdd('medium')).toBe(false);
    expect(canAutoAdd('low')).toBe(false);
    expect(canAutoAdd()).toBe(false);
  });

  it('keeps a near-name when only a lone wrong digit was read', () => {
    const { matches } = rankMatches(parsed({ number: 3, name: 'Pikachy' }), [
      card({ setId: '30th', setName: '30th', cardId: 'pika', localId: '025', name: 'Pikachu', official: 128 }),
      card({ setId: '30th', setName: '30th', cardId: 'other', localId: '003', name: 'Oddish', official: 128 }),
    ]);
    expect(matches[0].card.cardId).toBe('pika');
  });

  it('separates same-number cards across sets using the printed set code', () => {
    const pool = [
      card({ setId: 'sv01', setName: 'SVI', cardId: 'a', localId: '093', name: 'Lucario', official: 198, abbreviation: 'SVI' }),
      card({ setId: 'mep', setName: 'MEP Promos', cardId: 'b', localId: '093', name: 'Lucario', official: 225, abbreviation: 'MEP', isPromoSet: true }),
    ];
    const { matches } = rankMatches(parsed({ number: 93, setCode: 'MEP', isPromo: true, name: 'Lucario' }), pool);
    expect(matches[0].card.cardId).toBe('b');
    expect(matches[0].setMatch).toBe(true);
  });
});

describe('preferredVariant', () => {
  it('prefers the normal printing over a reverse holo', () => {
    const picked = preferredVariant([
      { variantKey: 'reverse', label: 'Reverse Holo' },
      { variantKey: 'normal', label: 'Normal' },
      { variantKey: 'holo', label: 'Holo' },
    ]);
    expect(picked?.variantKey).toBe('normal');
  });
});
