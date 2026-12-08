import { describe, expect, it } from 'vitest';
import type { SetSummary } from '../../data/types';
import { candidateSets } from './lookup';
import type { ParsedCardText } from './parseOcr';

function summary(id: string, official: number, order: number): SetSummary {
  return {
    id,
    name: id,
    seriesId: 'sv',
    seriesName: 'Scarlet & Violet',
    order,
    total: official + 10,
    official,
    isPromoSet: false,
  };
}

function parsed(total: number | null): ParsedCardText {
  return { number: 11, prefix: '', total, name: 'Fennekin', rawNumber: '', rawName: '' };
}

describe('candidateSets', () => {
  const sets = [summary('older', 86, 1), summary('newer', 86, 5), summary('other', 165, 9), summary('started', 86, 3)];

  it('keeps sets with that printed size, started binders first', () => {
    const ids = candidateSets(sets, parsed(86), new Set(['started'])).map((s) => s.id);
    expect(ids[0]).toBe('started');
    expect(ids).toContain('newer');
    expect(ids).not.toContain('other');
  });

  it('does not scan the whole catalog when the total was not read', () => {
    expect(candidateSets(sets, parsed(null))).toEqual([]);
  });
});
