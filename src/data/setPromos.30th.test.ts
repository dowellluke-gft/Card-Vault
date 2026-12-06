import { describe, expect, it } from 'vitest';
import { NO_ERA_EXTRAS, SUBSETS } from './subsets';
import { SET_PROMOS } from './setPromos';
import { ENERGIES_30TH, VARIANTS_30TH } from './guides/30th';
import { SET_SCHEMA } from './setData';
import { GUIDE_LAYOUT_REV, backGroups, groupOf } from '../store/binderSlots';
import type { SetData, Slot } from './types';
import type { SetCollection } from '../store/types';

/**
 * Regression: the PokéCottage 30th guide groups must stay present in the hand-maintained
 * promo lists. When this composition changes, bump SET_SCHEMA so every browser re-downloads
 * the set instead of keeping a stale IndexedDB copy (the Safari-vs-desktop binder mismatch).
 */
describe('30th Celebration back-of-binder groups', () => {
  it('lists the guide promo groups (energies, variants, jumbo) and excludes era basic energies', () => {
    const lists = SET_PROMOS['30th'] ?? [];
    expect(lists.map((l) => l.group)).toEqual([
      '30th Celebration promos',
      'First Partner promos',
      '30th Celebration energies',
      '30th Celebration variants',
    ]);
    expect(lists.find((l) => l.group === '30th Celebration promos')?.jumboGroup).toBe('Jumbo promos');
    expect(ENERGIES_30TH).toHaveLength(12);
    expect(VARIANTS_30TH).toHaveLength(40);
    expect(NO_ERA_EXTRAS.has('30th')).toBe(true);
    expect(SUBSETS['30th']?.[0]?.name).toBe('Classic Collection');
    expect(GUIDE_LAYOUT_REV['30th']).toBeGreaterThanOrEqual(1);
    // Guardrail: if you change the lists above, bump this too (and SET_SCHEMA in setData.ts).
    expect(SET_SCHEMA).toBeGreaterThanOrEqual(15);
  });

  it('backGroups surfaces every guide section from a composed set cache', () => {
    const slot = (partial: Partial<Slot> & Pick<Slot, 'key' | 'cardId' | 'localId' | 'name' | 'variantKey' | 'variantLabel'>): Slot => ({
      rarity: 'Promo',
      price: null,
      sort: 0,
      section: 3,
      promo: false,
      ...partial,
    });
    const data: SetData = {
      id: '30th',
      name: '30th Celebration',
      seriesName: 'Mega Evolution',
      releaseDate: '2026-01-01',
      total: 1,
      official: 1,
      isPromoSet: false,
      slots: [
        slot({ key: '30th-1|n', cardId: '30th-1', localId: '1', name: 'Main', variantKey: 'normal', variantLabel: 'Normal', section: 0, rarity: 'Common' }),
        slot({ key: 'cc|n', cardId: '30th-c-1', localId: 'CC001', name: 'CC', variantKey: 'normal', variantLabel: 'Normal', subset: 'Classic Collection', section: 0 }),
        slot({ key: 'rgb|n', cardId: '30th-r', localId: 'R', name: 'Mew', variantKey: 'normal', variantLabel: 'Normal', rarity: 'RGB Rare', section: 0 }),
        slot({ key: 'e|fixed', cardId: 'pc30-e', localId: 'MEE 002', name: 'Energy', variantKey: 'fixed', variantLabel: 'Stamp', promo: true, promoGroup: '30th Celebration energies' }),
        slot({ key: 'fp|p', cardId: 'mep-037', localId: '037', name: 'Bulbasaur', variantKey: 'pending', variantLabel: 'Promo', promo: true, promoGroup: 'First Partner promos' }),
        slot({ key: 'pr|p', cardId: 'mep-094', localId: '094', name: 'Promo', variantKey: 'holo', variantLabel: 'Holo', promo: true, promoGroup: '30th Celebration promos' }),
        slot({ key: 'v|fixed', cardId: 'pc30-v', localId: '1/132', name: 'Variant', variantKey: 'fixed', variantLabel: 'Stamp', promo: true, promoGroup: '30th Celebration variants' }),
        slot({ key: 'j|jumbo', cardId: 'mep-094', localId: '094', name: 'Jumbo', variantKey: 'holo.jumbo', variantLabel: 'Jumbo', promo: true, promoGroup: 'Jumbo promos' }),
      ],
      cardsFetchedAt: 1,
      pricesFetchedAt: 1,
      schema: SET_SCHEMA,
    };
    const sc: SetCollection = { copies: [{ id: 'c1', name: 'Copy 1' }], owned: {}, extras: {}, updatedAt: 1 };
    expect(groupOf(data.slots[3], false)).toBe('promos:30th Celebration energies');
    expect(backGroups(data, sc).map((g) => g.label)).toEqual([
      'Classic Collection',
      'RGB Rare cards',
      '30th Celebration energies',
      'First Partner promos',
      '30th Celebration promos',
      '30th Celebration variants',
      'Jumbo promos',
    ]);
  });
});
