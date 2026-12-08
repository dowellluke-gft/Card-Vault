import { describe, expect, it } from 'vitest';
import type { Slot } from '../data/types';
import {
  ALL_SENTINEL,
  CLEARED_SENTINEL,
  EMPTY_SHOPPING_FILTERS,
  SHOPPING_SORT_DEFAULT,
  chipsForDimension,
  clearMulti,
  compareCardNumber,
  compareNullableNumber,
  compareShoppingLines,
  cycleShoppingSort,
  defaultShoppingFilters,
  filterCopiesNeeding,
  filterShoppingLines,
  isAllSelected,
  isCleared,
  isUnrestricted,
  lineTotalValue,
  matchesMulti,
  normalizeShoppingSort,
  parseShoppingSortKey,
  pruneMulti,
  removeShoppingChip,
  resetShoppingFilters,
  selectAllMulti,
  shoppingActiveChips,
  shoppingFiltersForSession,
  shoppingFiltersFromSession,
  shoppingSortAria,
  shoppingTotals,
  slotGroupId,
  slotGroupLabel,
  sortRarities,
  sortShoppingLines,
  syncMultiSelection,
  toggleMulti,
  variantKind,
  type ShoppingChipOptions,
  type ShoppingFilterState,
  type SortableShoppingLine,
} from './listFilters';

const slot = (partial: Partial<Slot> & Pick<Slot, 'key' | 'localId' | 'name' | 'variantKey' | 'variantLabel'>): Slot => ({
  cardId: partial.cardId ?? partial.key.split('|')[0],
  rarity: 'Common',
  price: 1,
  promo: false,
  sort: 0,
  ...partial,
});

describe('matchesMulti / All / Clear', () => {
  const options = ['a', 'b', 'c'];

  it('treats empty and explicit Clear as unrestricted', () => {
    expect(isUnrestricted([])).toBe(true);
    expect(isCleared(clearMulti())).toBe(true);
    expect(isUnrestricted(clearMulti())).toBe(true);
    expect(matchesMulti([], 'Illustration Rare')).toBe(true);
    expect(matchesMulti(clearMulti(), 'Illustration Rare')).toBe(true);
    expect(matchesMulti(['Illustration Rare', 'Special Illustration Rare'], 'Illustration Rare')).toBe(true);
    expect(matchesMulti(['Illustration Rare'], 'Ultra Rare')).toBe(false);
  });

  it('All selects every option; Clear uses a sentinel', () => {
    expect(selectAllMulti(options)).toEqual(['a', 'b', 'c']);
    expect(isAllSelected(selectAllMulti(options), options)).toBe(true);
    expect(clearMulti()).toEqual([CLEARED_SENTINEL]);
    expect(isAllSelected(clearMulti(), options)).toBe(false);
  });

  it('explicit All (every option) is unrestricted for matching', () => {
    expect(matchesMulti(['a', 'b', 'c'], 'a', options)).toBe(true);
    expect(matchesMulti(['a', 'b', 'c'], 'z', options)).toBe(true);
    expect(matchesMulti(['a', 'b'], 'c', options)).toBe(false);
  });

  it('toggling off one value after All leaves a partial selection', () => {
    const all = selectAllMulti(options);
    expect(toggleMulti(all, 'b')).toEqual(['a', 'c']);
    expect(isAllSelected(toggleMulti(all, 'b'), options)).toBe(false);
  });

  it('toggling from Clear starts a fresh partial selection', () => {
    expect(toggleMulti(clearMulti(), 'b')).toEqual(['b']);
    expect(toggleMulti([], 'a')).toEqual(['a']);
  });

  it('toggling off the last value becomes explicit Clear', () => {
    expect(toggleMulti(['a'], 'a')).toEqual([CLEARED_SENTINEL]);
  });

  it('prunes stale values without collapsing All to Clear', () => {
    expect(pruneMulti(['a', 'b', 'c'], ['a', 'b'])).toEqual(['a', 'b']);
    expect(pruneMulti([], ['a', 'b'])).toEqual([]);
    expect(pruneMulti(clearMulti(), ['a', 'b'])).toEqual([CLEARED_SENTINEL]);
  });
});

describe('syncMultiSelection + defaultShoppingFilters', () => {
  it('defaults empty selection to All whenever options exist (incl. after Strict double-effect)', () => {
    expect(syncMultiSelection([], ['a', 'b', 'c'], [])).toEqual(['a', 'b', 'c']);
    expect(syncMultiSelection([], ['normal', 'holo', 'reverse'], [])).toEqual(['normal', 'holo', 'reverse']);
    // Same empty input after previousOptions already advanced must still become All
    expect(syncMultiSelection([], ['a', 'b', 'c'], ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('keeps explicit Clear across option changes', () => {
    expect(syncMultiSelection(clearMulti(), ['a', 'b', 'c'], ['a', 'b'])).toEqual([CLEARED_SENTINEL]);
    expect(syncMultiSelection(clearMulti(), ['a', 'b', 'c', 'd'], ['a', 'b', 'c'])).toEqual([CLEARED_SENTINEL]);
  });

  it('adds newly appeared options as selected without restoring deselected ones', () => {
    // User had All of a,b then deselected b → [a]; c appears → [a, c]
    expect(syncMultiSelection(['a'], ['a', 'b', 'c'], ['a', 'b'])).toEqual(['a', 'c']);
    // User had All → new option joins All
    expect(syncMultiSelection(['a', 'b'], ['a', 'b', 'c'], ['a', 'b'])).toEqual(['a', 'b', 'c']);
  });

  it('prunes removed options and leaves a stable partial selection alone', () => {
    expect(syncMultiSelection(['a', 'gone'], ['a', 'b'], ['a', 'gone', 'b'])).toEqual(['a']);
    expect(syncMultiSelection(['a', 'b'], ['a', 'b'], ['a', 'b'])).toEqual(['a', 'b']);
  });

  it('restores a session partial on first observation without forcing All', () => {
    expect(syncMultiSelection(['b'], ['a', 'b', 'c'], [])).toEqual(['b']);
  });

  it('defaultShoppingFilters selects every option in every dimension', () => {
    const options = {
      sets: ['30th', 'me'],
      copies: ['Copy 1', 'Copy 2'],
      rarities: ['Common', 'Rare'],
      kinds: ['normal', 'holo', 'reverse'],
      groups: ['main', 'subset:Classic Collection'],
    };
    const d = defaultShoppingFilters(options, 'price-asc');
    expect(d.sets).toEqual(options.sets);
    expect(d.copies).toEqual(options.copies);
    expect(d.rarities).toEqual(options.rarities);
    expect(d.kinds).toEqual(options.kinds);
    expect(d.groups).toEqual(options.groups);
    expect(d.maxPrice).toBe('');
    expect(d.q).toBe('');
    expect(d.sort).toBe('price-asc');
    expect(isAllSelected(d.kinds, options.kinds)).toBe(true);
  });

  it('ignores stale multi-selects (partials and __cleared__) when rehydrating from session', () => {
    const stale: Partial<ShoppingFilterState> = {
      sets: ['me'],
      copies: ['Copy 2'],
      rarities: [CLEARED_SENTINEL],
      kinds: ['holo'],
      groups: ['main'],
      maxPrice: '12.5',
      q: 'pikachu',
      sort: 'price-desc',
    };
    const loaded = shoppingFiltersFromSession(stale);
    expect(loaded.sets).toEqual([]);
    expect(loaded.copies).toEqual([]);
    expect(loaded.rarities).toEqual([]);
    expect(loaded.kinds).toEqual([]);
    expect(loaded.groups).toEqual([]);
    expect(loaded.maxPrice).toBe('12.5');
    expect(loaded.q).toBe('pikachu');
    expect(loaded.sort).toBe('price-desc');
    // Empty multi-selects then sync → All (fresh load default).
    expect(syncMultiSelection(loaded.sets, ['30th', 'me'], [])).toEqual(['30th', 'me']);
    expect(syncMultiSelection(loaded.rarities, ['Common', 'Rare'], [])).toEqual(['Common', 'Rare']);
    expect(shoppingFiltersForSession({ ...loaded, sets: ['me'], rarities: [CLEARED_SENTINEL] })).toEqual({
      maxPrice: '12.5',
      q: 'pikachu',
      sort: 'price-desc',
    });
  });

  it('Reset from a heavily filtered state selects every universe option and clears chips/search/price', () => {
    const universe: ShoppingChipOptions = {
      sets: ['30th', 'me', 'sv3'],
      copies: ['Copy 1', 'Copy 2', 'Copy 3'],
      rarities: ['Common', 'Rare', 'Illustration Rare', 'Ultra Rare'],
      kinds: ['normal', 'holo', 'reverse', 'pattern'],
      groups: ['main', 'subset:Classic Collection', 'energy'],
    };
    // Simulate a heavy facet-narrowed view (what chipOptions used to be mid-filter) vs the real universe.
    const narrowedFacet: ShoppingChipOptions = {
      sets: universe.sets,
      copies: ['Copy 1'],
      rarities: ['Rare'],
      kinds: ['holo'],
      groups: ['main'],
    };
    const heavy: ShoppingFilterState = {
      sets: ['me'],
      copies: ['Copy 1'],
      rarities: ['Rare'],
      kinds: ['holo'],
      groups: ['main'],
      maxPrice: '8',
      q: 'charizard',
      sort: 'qty-desc',
    };
    // Bug reproduction: Reset against narrowed facets misses Ultra Rare / Copy 2 / …
    const brokenReset = resetShoppingFilters(narrowedFacet, heavy.sort);
    expect(isAllSelected(brokenReset.rarities, universe.rarities)).toBe(false);
    expect(isAllSelected(brokenReset.copies, universe.copies)).toBe(false);

    // Fix: Reset against the unfiltered universe (what the Reset button must use).
    const afterReset = resetShoppingFilters(universe, heavy.sort);
    expect(afterReset.sets).toEqual(universe.sets);
    expect(afterReset.copies).toEqual(universe.copies);
    expect(afterReset.rarities).toEqual(universe.rarities);
    expect(afterReset.kinds).toEqual(universe.kinds);
    expect(afterReset.groups).toEqual(universe.groups);
    expect(afterReset.maxPrice).toBe('');
    expect(afterReset.q).toBe('');
    expect(afterReset.sort).toBe('qty-desc');
    for (const dim of ['sets', 'copies', 'rarities', 'kinds', 'groups'] as const) {
      expect(isAllSelected(afterReset[dim], universe[dim])).toBe(true);
    }
    // Chips / active count: All is the default — no multi-select chips after Reset.
    const chips = shoppingActiveChips(afterReset, { setName: (id) => id }, universe);
    expect(chips).toEqual([]);
    // Characteristic matching is unrestricted under explicit All (full list shown).
    expect(matchesMulti(afterReset.rarities, 'Ultra Rare', universe.rarities)).toBe(true);
    expect(matchesMulti(afterReset.kinds, 'pattern', universe.kinds)).toBe(true);
    expect(filterCopiesNeeding([{ name: 'Copy 3' }], afterReset.copies, universe.copies)).toEqual([
      { name: 'Copy 3' },
    ]);
  });

  it('explicit All still includes lines with missing rarity/variant like unrestricted', () => {
    const lines = [
      {
        setId: 's',
        copies: ['Copy 1'],
        qty: 1,
        slot: slot({
          key: '1|n',
          localId: '1',
          name: 'Missing rarity',
          variantKey: 'normal',
          variantLabel: 'Normal',
          rarity: '',
        }),
      },
      {
        setId: 's',
        copies: ['Copy 1'],
        qty: 1,
        slot: slot({
          key: '2|n',
          localId: '2',
          name: 'Has rarity',
          variantKey: 'holo',
          variantLabel: 'Holo',
          rarity: 'Rare',
        }),
      },
    ];
    const rarities = ['Rare'];
    const kinds = ['normal', 'holo'];
    const allSelected = filterShoppingLines(
      lines,
      { rarities: ['Rare'], kinds: ['normal', 'holo'], groups: [], q: '', maxPrice: '' },
      { rarities, kinds, groups: [] },
    );
    const unrestricted = filterShoppingLines(
      lines,
      { rarities: [], kinds: [], groups: [], q: '', maxPrice: '' },
      { rarities, kinds, groups: [] },
    );
    expect(allSelected.map((l) => l.slot.name)).toEqual(unrestricted.map((l) => l.slot.name));
    expect(allSelected.map((l) => l.slot.name)).toEqual(['Missing rarity', 'Has rarity']);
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
    const available = ['Copy 1', 'Copy 2', 'Copy 3'];
    expect(filterCopiesNeeding(need, []).map((c) => c.name)).toEqual(['Copy 1', 'Copy 2', 'Copy 3']);
    expect(filterCopiesNeeding(need, ['Copy 2']).map((c) => c.name)).toEqual(['Copy 2']);
    expect(filterCopiesNeeding(need, ['Copy 2', 'Copy 3']).map((c) => c.name)).toEqual(['Copy 2', 'Copy 3']);
    expect(filterCopiesNeeding(need, available, available).map((c) => c.name)).toEqual(['Copy 1', 'Copy 2', 'Copy 3']);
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

    const irSir = filterShoppingLines(lines, {
      rarities: ['Illustration Rare', 'Special Illustration Rare'],
      kinds: [],
      groups: [],
      q: '',
      maxPrice: '',
    });
    expect(irSir.map((l) => l.slot.name)).toEqual(['IR', 'SIR']);

    const collectors = filterShoppingLines(lines, {
      rarities: [],
      kinds: [],
      groups: ['subset:Classic Collection'],
      q: '',
      maxPrice: '',
    });
    expect(collectors.map((l) => l.slot.name)).toEqual(['IR']);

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
    const options = {
      sets: ['30th', 'me'],
      copies: ['Copy 1', 'Copy 2', 'Copy 3'],
      rarities: ['Illustration Rare', 'Special Illustration Rare', 'Common'],
      kinds: ['normal', 'promo'],
      groups: ['main'],
    };
    const chips = shoppingActiveChips(filters, { setName: (id) => (id === '30th' ? '30th Celebration' : id) }, options);
    expect(chips.map((c) => c.label)).toEqual([
      '30th Celebration',
      'Copy 2',
      'Illustration Rare',
      'Special Illustration Rare',
      '≤ $25',
      '“mew”',
    ]);
    const withoutCopy = removeShoppingChip(filters, chips[1]);
    expect(withoutCopy.copies).toEqual([CLEARED_SENTINEL]);
    expect(removeShoppingChip(filters, chips.find((c) => c.dimension === 'maxPrice')!).maxPrice).toBe('');
  });

  it('Activity-style chipsForDimension collapses All to one chip; shopping omits All chips', () => {
    expect(
      chipsForDimension('rarities', ['Common', 'Rare'], ['Common', 'Rare'], (r) => r, 'All rarities'),
    ).toEqual([{ key: 'rarities:all', dimension: 'rarities', value: ALL_SENTINEL, label: 'All rarities' }]);

    const filters = {
      ...EMPTY_SHOPPING_FILTERS,
      copies: ['Copy 1', 'Copy 2'],
      rarities: ['Common', 'Rare'],
    };
    const options = {
      sets: ['30th'],
      copies: ['Copy 1', 'Copy 2'],
      rarities: ['Common', 'Rare'],
      kinds: [] as string[],
      groups: [] as string[],
    };
    // Shopping: All is the default — no active chips (Reset bar stays clear).
    expect(shoppingActiveChips(filters, { setName: (id) => id }, options)).toEqual([]);

    // Partial still chips; removing the last value clears the dimension.
    const partial = { ...filters, copies: ['Copy 2'] };
    const chips = shoppingActiveChips(partial, { setName: (id) => id }, options);
    expect(chips.map((c) => c.label)).toEqual(['Copy 2']);
    expect(removeShoppingChip(partial, chips[0]).copies).toEqual([CLEARED_SENTINEL]);
  });

  it('sorts rarities by rank', () => {
    expect(sortRarities(['Special Illustration Rare', 'Common', 'Illustration Rare'])).toEqual([
      'Common',
      'Illustration Rare',
      'Special Illustration Rare',
    ]);
  });
});

describe('shopping column sort', () => {
  const line = (
    partial: Partial<SortableShoppingLine> & {
      localId?: string;
      name?: string;
      variantLabel?: string;
      price?: number | null;
      rarity?: string;
    },
  ): SortableShoppingLine => ({
    setName: partial.setName ?? 'Set A',
    qty: partial.qty ?? 1,
    slot: {
      localId: partial.localId ?? partial.slot?.localId ?? '001',
      name: partial.name ?? partial.slot?.name ?? 'Card',
      variantLabel: partial.variantLabel ?? partial.slot?.variantLabel ?? 'Normal',
      rarity: partial.rarity ?? partial.slot?.rarity ?? 'Common',
      price: partial.price !== undefined ? partial.price : (partial.slot?.price ?? 1),
    },
  });

  it('cycles header sort asc → desc → default', () => {
    expect(cycleShoppingSort(SHOPPING_SORT_DEFAULT, 'price')).toBe('price-asc');
    expect(cycleShoppingSort('price-asc', 'price')).toBe('price-desc');
    expect(cycleShoppingSort('price-desc', 'price')).toBe(SHOPPING_SORT_DEFAULT);
    expect(cycleShoppingSort('qty-asc', 'card')).toBe('card-asc');
  });

  it('maps legacy session keys and sets aria-sort', () => {
    expect(normalizeShoppingSort('expensive')).toBe('price-desc');
    expect(normalizeShoppingSort('cheap')).toBe('price-asc');
    expect(normalizeShoppingSort('number')).toBe('card-asc');
    expect(normalizeShoppingSort('qty')).toBe('qty-desc');
    expect(parseShoppingSortKey('line-asc')).toEqual({ column: 'line', dir: 'asc', key: 'line-asc' });
    expect(shoppingSortAria('price-desc', 'price')).toBe('descending');
    expect(shoppingSortAria('price-desc', 'card')).toBe('none');
    expect(shoppingSortAria('line-asc', 'running')).toBe('ascending');
  });

  it('compares card numbers with name tie-break', () => {
    const a = line({ localId: '2', name: 'B' });
    const b = line({ localId: '10', name: 'A' });
    const c = line({ localId: '2', name: 'A' });
    expect(compareCardNumber(a, b)).toBeLessThan(0);
    expect(compareCardNumber(c, a)).toBeLessThan(0);
  });

  it('keeps null market prices last in both directions', () => {
    expect(compareNullableNumber(null, 5, 1)).toBeGreaterThan(0);
    expect(compareNullableNumber(null, 5, -1)).toBeGreaterThan(0);
    expect(compareNullableNumber(2, null, -1)).toBeLessThan(0);
    expect(compareNullableNumber(2, 10, 1)).toBeLessThan(0);
    expect(compareNullableNumber(10, 2, -1)).toBeLessThan(0);
  });

  it('sorts each column by its nature', () => {
    const rows = [
      line({ setName: 'Zard Set', localId: '010', name: 'Zard', variantLabel: 'Holo', qty: 1, price: 50 }),
      line({ setName: 'Alpha', localId: '002', name: 'Bulba', variantLabel: 'Normal', qty: 3, price: 2 }),
      line({ setName: 'Alpha', localId: '001', name: 'Mew', variantLabel: 'Reverse', qty: 2, price: null }),
    ];

    expect([...rows].sort((a, b) => compareShoppingLines(a, b, 'card-asc')).map((r) => r.slot.localId)).toEqual([
      '001',
      '002',
      '010',
    ]);
    expect([...rows].sort((a, b) => compareShoppingLines(a, b, 'set-asc')).map((r) => r.setName)).toEqual([
      'Alpha',
      'Alpha',
      'Zard Set',
    ]);
    expect([...rows].sort((a, b) => compareShoppingLines(a, b, 'variant-asc')).map((r) => r.slot.variantLabel)).toEqual([
      'Holo',
      'Normal',
      'Reverse',
    ]);
    expect([...rows].sort((a, b) => compareShoppingLines(a, b, 'qty-desc')).map((r) => r.qty)).toEqual([3, 2, 1]);
    expect([...rows].sort((a, b) => compareShoppingLines(a, b, 'price-asc')).map((r) => r.slot.price)).toEqual([
      2,
      50,
      null,
    ]);
    expect([...rows].sort((a, b) => compareShoppingLines(a, b, 'price-desc')).map((r) => r.slot.price)).toEqual([
      50,
      2,
      null,
    ]);
    expect(lineTotalValue(rows[0])).toBe(50);
    expect(lineTotalValue(rows[2])).toBeNull();
    expect([...rows].sort((a, b) => compareShoppingLines(a, b, 'line-desc')).map((r) => lineTotalValue(r))).toEqual([
      50,
      6,
      null,
    ]);
  });

  it('sortShoppingLines leaves set-order untouched and sorts running/line the same', () => {
    const rows = [
      line({ localId: '003', price: 1, qty: 1 }),
      line({ localId: '001', price: 10, qty: 2 }),
      line({ localId: '002', price: 3, qty: 1 }),
    ];
    const untouched = sortShoppingLines([...rows], SHOPPING_SORT_DEFAULT);
    expect(untouched.map((r) => r.slot.localId)).toEqual(['003', '001', '002']);
    expect(sortShoppingLines([...rows], 'line-asc').map((r) => r.slot.localId)).toEqual(['003', '002', '001']);
  });
});
