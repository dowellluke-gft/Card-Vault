import { describe, expect, it } from 'vitest';
import type { Slot } from '../data/types';
import type { SetCollection } from './types';
import {
  everyCopyOwnsSlot,
  fullyOwnedFalsePositives,
  shoppingCardSubtitle,
  shoppingCardTitle,
  shoppingNeedCopiesLabel,
  shoppingNeedLines,
} from './shoppingNeeds';
import { copiesNeeding } from './stats';

function slot(partial: Partial<Slot> & Pick<Slot, 'key' | 'localId' | 'name' | 'variantKey' | 'variantLabel'>): Slot {
  return {
    cardId: partial.key.split('|')[0],
    rarity: 'Rare Holo',
    price: 1,
    sort: 0,
    section: 0,
    promo: false,
    ...partial,
  };
}

/** 30th Celebration–style Mewtwo #63: main holo + reverse, plus What's Your Favorite? variant. */
const mewtwoHolo = slot({
  key: '30th-63|holo',
  cardId: '30th-63',
  localId: '63',
  name: 'Mewtwo',
  variantKey: 'holo',
  variantLabel: 'Holo',
  rarity: 'Rare Holo',
});
const mewtwoReverse = slot({
  key: '30th-63|reverse',
  cardId: '30th-63',
  localId: '63',
  name: 'Mewtwo',
  variantKey: 'reverse',
  variantLabel: 'Reverse Holo',
  rarity: 'Rare Holo',
  section: 1,
});
const mewtwoFavorite = slot({
  key: 'pc30-237-mewtwo-what-s-your-favorite|fixed',
  cardId: 'pc30-237-mewtwo-what-s-your-favorite',
  localId: '063/128',
  name: 'Mewtwo',
  variantKey: 'fixed',
  variantLabel: "What's Your Favorite?",
  rarity: 'Variant',
  promo: true,
  promoGroup: '30th Celebration variants',
  section: 3,
});

const slots = [mewtwoHolo, mewtwoReverse, mewtwoFavorite];

function collection(owned: SetCollection['owned'], copies = 1): SetCollection {
  return {
    copies: Array.from({ length: copies }, (_, i) => ({ id: `c${i + 1}`, name: `Copy ${i + 1}` })),
    owned,
    extras: {},
    updatedAt: 1,
  };
}

describe('shopping needs are per exact variant key', () => {
  it('owning Mewtwo #63 Holo still lists Reverse Holo and What\'s Your Favorite? as needed', () => {
    const sc = collection({ c1: { [mewtwoHolo.key]: { c: 'NM' } } });
    expect(copiesNeeding(sc, mewtwoHolo)).toEqual([]);
    expect(copiesNeeding(sc, mewtwoReverse).map((c) => c.id)).toEqual(['c1']);
    expect(copiesNeeding(sc, mewtwoFavorite).map((c) => c.id)).toEqual(['c1']);

    const lines = shoppingNeedLines(sc, slots);
    expect(lines.map((l) => l.slot.key)).toEqual([mewtwoReverse.key, mewtwoFavorite.key]);
    expect(lines.every((l) => l.slot.name === 'Mewtwo')).toBe(true);
    expect(lines.find((l) => l.slot.key === mewtwoHolo.key)).toBeUndefined();
  });

  it('does not share ownership across variants (holo mark ≠ reverse mark)', () => {
    const sc = collection({ c1: { [mewtwoHolo.key]: { c: 'NM' } } });
    expect(!!sc.owned.c1?.[mewtwoHolo.key]).toBe(true);
    expect(!!sc.owned.c1?.[mewtwoReverse.key]).toBe(false);
    expect(everyCopyOwnsSlot(sc, mewtwoHolo.key)).toBe(true);
    expect(everyCopyOwnsSlot(sc, mewtwoReverse.key)).toBe(false);
  });

  it('multi-copy: owning copy 1 of reverse still needs copy 2 of that same printing', () => {
    const sc = collection({ c1: { [mewtwoReverse.key]: { c: 'NM' } } }, 2);
    const lines = shoppingNeedLines(sc, [mewtwoReverse]);
    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(1);
    expect(lines[0].copies).toEqual(['Copy 2']);
  });

  it('scan: no card whose every required copy is owned appears in the list', () => {
    const sc = collection(
      {
        c1: {
          [mewtwoHolo.key]: { c: 'NM' },
          [mewtwoReverse.key]: { c: 'NM' },
          [mewtwoFavorite.key]: { c: 'NM' },
        },
        c2: {
          [mewtwoHolo.key]: { c: 'LP' },
          // reverse still missing in copy 2
          [mewtwoFavorite.key]: { c: 'NM' },
        },
      },
      2,
    );
    const lines = shoppingNeedLines(sc, slots);
    expect(fullyOwnedFalsePositives(sc, slots)).toEqual([]);
    // Only reverse for Copy 2 should remain.
    expect(lines.map((l) => ({ key: l.slot.key, copies: l.copies }))).toEqual([
      { key: mewtwoReverse.key, copies: ['Copy 2'] },
    ]);
    for (const line of lines) {
      expect(everyCopyOwnsSlot(sc, line.slot.key)).toBe(false);
      for (const name of line.copies) {
        const copy = sc.copies.find((c) => c.name === name)!;
        expect(sc.owned[copy.id]?.[line.slot.key]).toBeFalsy();
      }
    }
  });

  it('dismissed slots are omitted even when still needed', () => {
    const sc = collection({});
    const lines = shoppingNeedLines(sc, slots, {
      isDismissed: (k) => k === mewtwoReverse.key,
    });
    expect(lines.map((l) => l.slot.key)).toEqual([mewtwoHolo.key, mewtwoFavorite.key]);
  });
});

describe('shopping row labels', () => {
  it('keeps number+name in the title and variant as its own subtitle field', () => {
    expect(shoppingCardTitle(mewtwoReverse)).toBe('#63 Mewtwo');
    expect(shoppingCardSubtitle(mewtwoReverse)).toEqual({ variant: 'Reverse Holo', rarity: 'Rare Holo' });
    expect(shoppingCardTitle(mewtwoFavorite)).toBe('#063/128 Mewtwo');
    expect(shoppingCardSubtitle(mewtwoFavorite).variant).toBe("What's Your Favorite?");
  });

  it('always names the copy that still needs the printing', () => {
    expect(shoppingNeedCopiesLabel(['Copy 2'])).toBe('Needed in Copy 2');
    expect(shoppingNeedCopiesLabel(['Copy 1', 'Copy 3'])).toBe('Needed in Copy 1, Copy 3');
    expect(shoppingNeedCopiesLabel(['A', 'B', 'C', 'D'])).toBe('Needed in 4 copies');
    expect(shoppingNeedCopiesLabel([])).toBeNull();
  });
});
