import { describe, expect, it } from 'vitest';
import type { Slot } from '../data/types';
import { activityWhen, type ActivityEntry } from '../store/activity';
import { UNKNOWN_CARD, UNKNOWN_SET, withActivityNames } from './activityNames';

const entry = (over: Partial<ActivityEntry>): ActivityEntry => ({ id: 'x', groupId: 'x', at: 0, kind: 'added', setId: 'sv03.5', setName: 'sv03.5', ...over });
const pikachu = { key: 'sv03.5-025|normal', cardId: 'sv03.5-025', localId: '025', name: 'Pikachu', rarity: 'Common', variantLabel: 'Normal' } as Slot;
const src = {
  setName: (id: string) => (id === 'sv03.5' ? '151' : undefined),
  slotsBySet: { 'sv03.5': [pikachu] },
  sealedBySet: { 'sv03.5': { setId: 'sv03.5', updatedAt: '', products: [{ id: 9, name: '151 Booster Bundle', price: null }] } },
};

describe('withActivityNames', () => {
  it('fills in card and set names', () => {
    expect(withActivityNames([entry({ slotKey: pikachu.key })], src)[0]).toMatchObject({ cardName: 'Pikachu', localId: '025', variantLabel: 'Normal', setName: '151' });
  });
  it('finds the card when its printing was renamed, without guessing the printing', () => {
    const [e] = withActivityNames([entry({ slotKey: 'sv03.5-025|normal.old-stamp' })], src);
    expect(e).toMatchObject({ cardName: 'Pikachu' });
    expect(e.variantLabel).toBeUndefined();
  });
  it('never falls back to the slot key', () => {
    expect(withActivityNames([entry({ slotKey: 'other-1|normal' })], src)[0].cardName).toBe(UNKNOWN_CARD);
  });
  it('never falls back to the set id', () => {
    expect(withActivityNames([entry({ setId: 'zz9', setName: 'zz9' })], src)[0].setName).toBe(UNKNOWN_SET);
  });
  it('names sealed products', () => {
    const named = withActivityNames([entry({ kind: 'sealed_added', sealedId: '9', sealedName: 'Product 9' }), entry({ kind: 'sealed_added', sealedId: '8', sealedName: 'Product 8' })], src);
    expect(named.map((e) => e.sealedName)).toEqual(['151 Booster Bundle', 'Sealed product']);
  });
  it('leaves complete entries untouched', () => {
    const e = entry({ slotKey: pikachu.key, cardName: 'Mew', setName: 'Custom' });
    expect(withActivityNames([e], src)[0]).toBe(e);
  });
});

describe('activityWhen', () => {
  it('never shows a made-up date for undated history', () => {
    expect(activityWhen(entry({ undated: true }))).toEqual({ label: 'Before tracking began' });
    expect(activityWhen(entry({ at: 1_790_000_000_000 })).iso).toBe(new Date(1_790_000_000_000).toISOString());
  });
});
