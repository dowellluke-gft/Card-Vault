import { describe, expect, it } from 'vitest';
import type { SetSummary } from '../../data/types';
import { candidateSets } from './lookup';
import type { ParsedCardText } from './parseOcr';

function summary(id: string, official: number, order: number, isPromoSet = false): SetSummary {
  return {
    id,
    name: id,
    seriesId: 'sv',
    seriesName: 'Scarlet & Violet',
    order,
    total: official + 10,
    official,
    isPromoSet,
  };
}

function parsed(partial: Partial<ParsedCardText> & Pick<ParsedCardText, 'total'>): ParsedCardText {
  return {
    number: 11,
    prefix: '',
    name: 'Fennekin',
    setCode: '',
    regulationMark: '',
    isPromo: false,
    collectionIndex: null,
    rawNumber: '',
    rawName: '',
    ...partial,
  };
}

describe('candidateSets', () => {
  const sets = [
    summary('older', 86, 1),
    summary('newer', 86, 5),
    summary('other', 165, 9),
    summary('started', 86, 3),
    summary('sv01', 198, 10),
    summary('mep', 225, 11, true),
  ];

  it('keeps sets with that printed size, started binders first', () => {
    const ids = candidateSets(sets, parsed({ total: 86 }), new Set(['started'])).map((s) => s.id);
    expect(ids[0]).toBe('started');
    expect(ids).toContain('newer');
    expect(ids).not.toContain('other');
  });

  it('does not scan the whole catalog when the total was not read', () => {
    expect(candidateSets(sets, parsed({ total: null }))).toEqual([]);
  });

  it('narrows by printed set code (MEP promo vs main-set same number)', () => {
    const ids = candidateSets(sets, parsed({ total: null, setCode: 'MEP', isPromo: true, number: 93 })).map((s) => s.id);
    expect(ids).toEqual(['mep']);
  });

  it('prefers set-code intersection when total and code both exist', () => {
    const ids = candidateSets(sets, parsed({ total: 198, setCode: 'SVI' })).map((s) => s.id);
    expect(ids[0]).toBe('sv01');
  });
});
