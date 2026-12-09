import { describe, expect, it } from 'vitest';
import { applyIdentityToMatches, identifyFromOcr, validateIdentity } from './cardIdentity';
import type { MatchCard, RankedMatch } from './match';

function card(partial: Partial<MatchCard> & Pick<MatchCard, 'cardId' | 'localId' | 'name' | 'setId'>): MatchCard {
  return {
    setName: partial.setId,
    official: 128,
    total: 161,
    ...partial,
  };
}

function ranked(c: MatchCard, extra: Partial<RankedMatch> = {}): RankedMatch {
  return {
    card: c,
    score: 0.5,
    nameScore: 0.2,
    numberMatch: false,
    totalMatch: false,
    setMatch: false,
    nameMatch: false,
    symbolMatch: false,
    ...extra,
  };
}

describe('cardIdentity', () => {
  it('reads dual 30th numbers into card number + collection index', () => {
    const id = identifyFromOcr({
      numberText: '052/128\n30/30\n30C EN',
      nameText: 'BASIC\nPikachu\nHP 70',
    });
    expect(id.number).toBe(52);
    expect(id.total).toBe(128);
    expect(id.collectionIndex).toBe(30);
    expect(id.stamps).toContain('30th-celebration');
    expect(id.name).toBe('Pikachu');
    expect(validateIdentity(id).ok).toBe(true);
  });

  it('never treats 30/30 alone as the card number', () => {
    const id = identifyFromOcr({ numberText: '30/30', nameText: 'Pikachu' });
    expect(id.collectionIndex).toBe(30);
    expect(id.number).toBeNull();
    expect(id.total).toBeNull();
  });

  it('keeps owner prefixes and modern suffixes on the name', () => {
    const id = identifyFromOcr({ nameText: "Team Rocket's Pikachu ex", numberText: '001/198' });
    expect(id.name).toMatch(/Team Rocket/i);
    expect(id.suffixes).toContain('ex');
    expect(id.ownerPrefix).toBeTruthy();
  });

  it('rejects a confident wrong-name candidate (Prism Tower vs Fennekin)', () => {
    const id = identifyFromOcr({ numberText: '011/086', nameText: 'Fennekin' });
    const bad = ranked(card({ setId: 'xy', cardId: 'prism', localId: '011', name: 'Prism Tower', official: 86 }), {
      numberMatch: true,
      totalMatch: true,
      nameScore: 0.1,
      nameMatch: false,
      score: 0.55,
    });
    const good = ranked(card({ setId: 'sv6.5', cardId: 'fen', localId: '011', name: 'Fennekin', official: 86 }), {
      numberMatch: true,
      totalMatch: true,
      nameScore: 1,
      nameMatch: true,
      setMatch: true,
      score: 0.9,
    });
    const gated = applyIdentityToMatches(id, [bad, good]);
    expect(gated.matches.some((m) => m.card.cardId === 'prism')).toBe(false);
    expect(gated.matches[0]?.card.cardId).toBe('fen');
    expect(gated.confident).toBe(true);
  });

  it('boosts the celebration-index binder mapping', () => {
    const id = identifyFromOcr({ numberText: '30/30', nameText: 'Pikachu' });
    const hit = ranked(card({ setId: '30th', cardId: '30th-052', localId: '052', name: 'Pikachu' }), {
      nameScore: 1,
      nameMatch: true,
      score: 0.5,
    });
    const other = ranked(card({ setId: '30th', cardId: '30th-025', localId: '025', name: 'Pikachu' }), {
      nameScore: 1,
      nameMatch: true,
      score: 0.5,
    });
    const gated = applyIdentityToMatches(id, [other, hit]);
    expect(gated.matches[0]?.card.cardId).toBe('30th-052');
  });
});
