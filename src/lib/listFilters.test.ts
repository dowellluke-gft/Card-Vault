import { describe, expect, it } from 'vitest';
import type { Slot } from '../data/types';
import {
  EMPTY_SHOPPING_FILTERS,
  filterCopiesNeeding,
  filterShoppingLines,
  isUnrestricted,
  matchesMulti,
  normalizeMulti,
  removeShoppingChip,
  shoppingActiveChips,
  shoppingTotals,
  slotGroupId,
  slotGroupLabel,
  sortRarities,
  toggleMulti,
  variantKind,
} from './listFilters';

const slot = (partial: Partial<Slot> & Pick<Slot, 'key' | 'localId' | 'name' | 'variantKey' | 'variantLabel'>): Slot => ({
  cardId: partial.cardId ?? partial.key.split('|')[0],
  rarity: 'Common',
  price: 1,
  promo: false,
  sort: 0,
  ...partial,
});

describe('matchesMulti / toggle / normalize', () => {
  it('treats empty selection as unrestricted', () => {
    expect(isUnrestricted([])).toBe(true);
    expect(matchesMulti([], 'Illustration Rare')).toBe(true);
    expect(matchesMulti(['Illustration Rare', 'Special Illustration Rare'], 'Illustration Rare')).toBe(true);
    expect(matchesMulti(['Illustration Rare'], 'Ultra Rare')).toBe(false);
  });

  it('toggles values on and off', () => {
    expect(toggleMulti([], 'a')).toEqual(['a']);
    expect(toggleMulti(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('normalizes a full selection back to unrestricted', () => {
    expect(normalizeMulti(['a', 'b'], ['a', 'b'])).toEqual([]);
    expect(normalizeMulti(['a'], ['a', 'b'])).toEqual(['a']);
  });
});

describe('variantKind + slot groups', () => {
  it('classifies printing kinds', () => {
    expect(variantKind(slot({ key: '1|n', localId: '1', name: 'A', variantKey: 'normal', variantLabel: 'Normal' }))).toBe('normal');
    expect(variantKind(slot({ key: '1|r', localId: '1', name: 'A', variantKey: 'reverse', variantLabel: 'Reverse' }))).toBe('reverse');
    expect(variantKind(slot({ key: '1|p', localId: '1', name: 'A', variantKey: 'holo', variantLabel: 'Promo', promo: true }))).toBe('promo');
  });

  it('labels Classic Collection and energies via binder groups', () => {
    const cc = slot({
      key: 'cc|n',
      localId: 'CC001',
      name: 'CC',
      variantKey: 'normal',
      variantLabel: 'Normal',
      subset: 'Classic Collection',
    });
    expect(slotGroupId(cc)).toBe('subset:Classic Collection');
    expect(slotGroupLabel(slotGroupId(cc))).toBe('Classic Collection');

    const energy = slot({
      key: 'e|f',
      localId: 'MEE 002',
      name: 'Fire',
      variantKey: 'fixed',
      variantLabel: 'Stamp',
      promo: true,
      promoGroup: '30th Celebration energies',
    });
    expect(slotGroupLabel(slotGroupId(energy))).toBe('30th Celebration energies');
    expect(slotGroupLabel('main')).toBe('Main set');
  });
});

describe('filterCopiesNeeding + shopping line filters', () => {
  it('limits needing copies to the selected subset (OR within copy dimension)', () => {
    const need = [{ name: 'Copy 1' }, { name: 'Copy 2' }, { name: 'Copy 3' }];
    expect(filterCopiesNeeding(need, []).map((c) => c.name)).toEqual(['Copy 1', 'Copy 2', 'Copy 3']);
    expect(filterCopiesNeeding(need, ['Copy 2']).map((c) => c.name)).toEqual(['Copy 2']);
    expect(filterCopiesNeeding(need, ['Copy 2', 'Copy 3']).map((c) => c.name)).toEqual(['Copy 2', 'Copy 3']);
  });

  it('ANDs rarities × groups × kinds and ORs within each', () => {
    const lines = [
      {
        setId: '30th',
        copies: ['Copy 2'],
        qty: 1,
        slot: slot({
          key: 'a|n',
          localId: '1',
          name: 'IR',
          variantKey: 'normal',
          variantLabel: 'Normal',
          rarity: 'Illustration Rare',
          subset: 'Classic Collection',
        }),
      },
      {
        setId: '30th',
        copies: ['Copy 2'],
        qty: 1,
        slot: slot({
          key: 'b|n',
          localId: '2',
          name: 'SIR',
          variantKey: 'normal',
          variantLabel: 'Normal',
          rarity: 'Special Illustration Rare',
        }),
      },
      {
        setId: '30th',
        copies: ['Copy 3'],
        qty: 1,
        isPromoSet: false,
        slot: slot({
          key: 'c|p',
          localId: '094',
          name: 'Promo',
          variantKey: 'holo',
          variantLabel: 'Holo',
          rarity: 'Promo',
          promo: true,
          promoGroup: '30th Celebration promos',
        }),
      },
    ];

    // IR + SIR for all groups → both illustration lines
    const irSir = filterShoppingLines(lines, {
      rarities: ['Illustration Rare', 'Special Illustration Rare'],
      kinds: [],
      groups: [],
      q: '',
      maxPrice: '',
    });
    expect(irSir.map((l) => l.slot.name)).toEqual(['IR', 'SIR']);

    // Classic Collection only
    const collectors = filterShoppingLines(lines, {
      rarities: [],
      kinds: [],
      groups: ['subset:Classic Collection'],
      q: '',
      maxPrice: '',
    });
    expect(collectors.map((l) => l.slot.name)).toEqual(['IR']);

    // Promos group
    const promos = filterShoppingLines(lines, {
      rarities: [],
      kinds: [],
      groups: ['promos:30th Celebration promos'],
      q: '',
      maxPrice: '',
    });
    expect(promos.map((l) => l.slot.name)).toEqual(['Promo']);
  });

  it('applies max price and search', () => {
    const lines = [
      { setId: 's', copies: ['Copy 1'], qty: 2, slot: slot({ key: '1|n', localId: '001', name: 'Pikachu', variantKey: 'normal', variantLabel: 'Normal', price: 5 }) },
      { setId: 's', copies: ['Copy 1'], qty: 1, slot: slot({ key: '2|n', localId: '002', name: 'Mew', variantKey: 'normal', variantLabel: 'Normal', price: 40 }) },
      { setId: 's', copies: ['Copy 1'], qty: 1, slot: slot({ key: '3|n', localId: '003', name: 'Unknown', variantKey: 'normal', variantLabel: 'Normal', price: null }) },
    ];
    expect(filterShoppingLines(lines, { rarities: [], kinds: [], groups: [], q: '', maxPrice: '10' }).map((l) => l.slot.name)).toEqual(['Pikachu']);
    expect(filterShoppingLines(lines, { rarities: [], kinds: [], groups: [], q: 'mew', maxPrice: '' }).map((l) => l.slot.name)).toEqual(['Mew']);
    expect(filterShoppingLines(lines, { rarities: [], kinds: [], groups: [], q: '1', maxPrice: '' }).map((l) => l.slot.name)).toEqual(['Pikachu']);
  });
});

describe('totals and active chips', () => {
  it('totals qty and cost for the filtered copy subset', () => {
    const lines = [
      { qty: 1, slot: { price: 10 } },
      { qty: 2, slot: { price: 5 } },
      { qty: 1, slot: { price: null } },
    ];
    expect(shoppingTotals(lines)).toEqual({ totalQty: 4, total: 20, unpriced: 1 });
  });

  it('builds removable summary chips and clears dimensions', () => {
    const filters = {
      ...EMPTY_SHOPPING_FILTERS,
      sets: ['30th'],
      copies: ['Copy 2'],
      rarities: ['Illustration Rare', 'Special Illustration Rare'],
      maxPrice: '25',
      q: 'mew',
    };
    const chips = shoppingActiveChips(filters, { setName: (id) => (id === '30th' ? '30th Celebration' : id) });
    expect(chips.map((c) => c.label)).toEqual([
      '30th Celebration',
      'Copy 2',
      'Illustration Rare',
      'Special Illustration Rare',
      '≤ $25',
      '“mew”',
    ]);
    const withoutCopy = removeShoppingChip(filters, chips[1]);
    expect(withoutCopy.copies).toEqual([]);
    expect(removeShoppingChip(filters, chips.find((c) => c.dimension === 'maxPrice')!).maxPrice).toBe('');
  });

  it('sorts rarities by rank', () => {
    expect(sortRarities(['Special Illustration Rare', 'Common', 'Illustration Rare'])).toEqual([
      'Common',
      'Illustration Rare',
      'Special Illustration Rare',
    ]);
  });
});
