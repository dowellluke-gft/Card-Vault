import { describe, expect, it } from 'vitest';
import type { Slot } from '../data/types';
import { compareSlotsByNumber, formatCollectorNumber, sortSlotsForList } from './collectionList';

const slot = (partial: Partial<Slot> & Pick<Slot, 'key' | 'localId' | 'name'>): Slot => ({
  cardId: partial.cardId ?? partial.key.split('|')[0],
  rarity: partial.rarity ?? 'Common',
  variantKey: partial.variantKey ?? 'normal',
  variantLabel: partial.variantLabel ?? 'Normal',
  price: partial.price !== undefined ? partial.price : 1,
  promo: false,
  sort: 0,
  ...partial,
});

describe('formatCollectorNumber', () => {
  it('formats plain numbers as #NNN/TTT with padded total', () => {
    expect(formatCollectorNumber('011', 165)).toBe('#011/165');
    expect(formatCollectorNumber('4', 102)).toBe('#4/102');
    expect(formatCollectorNumber('004', 102)).toBe('#004/102');
  });

  it('keeps prefixed / slash numbers without inventing a total', () => {
    expect(formatCollectorNumber('TG05')).toBe('#TG05');
    expect(formatCollectorNumber('1/82')).toBe('#1/82');
    expect(formatCollectorNumber('#12/100')).toBe('#12/100');
  });

  it('handles empty ids', () => {
    expect(formatCollectorNumber('')).toBe('#—');
  });
});

describe('sortSlotsForList', () => {
  const rows = [
    slot({ key: 'c|n', localId: '010', name: 'Zard', price: 40 }),
    slot({ key: 'a|n', localId: '002', name: 'Bulba', price: 2 }),
    slot({ key: 'b|n', localId: '001', name: 'Mew', price: null }),
  ];

  it('sorts by collector number by default', () => {
    expect(sortSlotsForList(rows).map((s) => s.localId)).toEqual(['001', '002', '010']);
  });

  it('sorts missing by price with nulls last', () => {
    expect(sortSlotsForList(rows, 'cheap').map((s) => s.localId)).toEqual(['002', '010', '001']);
    expect(sortSlotsForList(rows, 'expensive').map((s) => s.localId)).toEqual(['010', '002', '001']);
  });

  it('ties number sort with name then variant', () => {
    const twins = [
      slot({ key: '2|r', localId: '2', name: 'B', variantLabel: 'Reverse' }),
      slot({ key: '2|n', localId: '2', name: 'A', variantLabel: 'Normal' }),
      slot({ key: '2|h', localId: '2', name: 'A', variantLabel: 'Holo' }),
    ];
    expect(twins.sort(compareSlotsByNumber).map((s) => `${s.name}:${s.variantLabel}`)).toEqual([
      'A:Holo',
      'A:Normal',
      'B:Reverse',
    ]);
  });
});
