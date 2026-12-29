import { beforeEach, describe, expect, it } from 'vitest';
import { mergeForSync } from '../cloud/merge';
import { MAX_ACTIVITY_ENTRIES, mergeActivityLogs, reduceActivity, type ActivityEntry } from './activity';
import { applyActivityBackfill } from './activityBackfill';
import { BEFORE_TRACKING_AT } from './backfillRows';
import { mergeCollections } from './backup';
import * as store from './collection';
import type { PersistenceAdapter } from './persistence';
import { normalize } from './persistence';
import { emptyCollection, type CollectionState, type SetCollection } from './types';

const T0 = 1_790_000_000_000;
const slot = (i: number) => `sv1-${String(i).padStart(4, '0')}|normal`;
const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => i + from);

function real(id: string, over: Partial<ActivityEntry> = {}): ActivityEntry {
  return { id, groupId: id, at: T0, kind: 'added', setId: 'sv1', setName: 'Scarlet & Violet', copyId: 'c1', copyName: 'Copy 1', ...over };
}
/** Real entries about things other than owned cards, so they never cover a backfilled card. */
const unrelated = (n: number, from = 0, prefix = 'live') =>
  range(n, from).map((i) => real(`${prefix}${i}`, { kind: 'condition_set', slotKey: slot(i), at: T0 + i }));
const addedReal = (n: number, from = 0, prefix = 'add') => range(n, from).map((i) => real(`${prefix}${i}`, { slotKey: slot(i), at: T0 + i }));

function owning(cards: number[], over: Partial<SetCollection> = {}): SetCollection {
  return {
    copies: [{ id: 'c1', name: 'Copy 1' }],
    owned: { c1: Object.fromEntries(cards.map((i) => [slot(i), { c: 'NM' as const }])) },
    extras: {},
    updatedAt: 1,
    ...over,
  };
}
const collection = (sc: SetCollection, activity: ActivityEntry[] = [], over: Partial<CollectionState> = {}): CollectionState => ({
  ...emptyCollection(),
  updatedAt: 1,
  sets: { sv1: sc },
  activity,
  ...over,
});

const realOf = (s: CollectionState) => (s.activity ?? []).filter((e) => !e.backfilled);
const filledOf = (s: CollectionState) => (s.activity ?? []).filter((e) => e.backfilled);
const ids = (es: ActivityEntry[]) => es.map((e) => e.id).sort();
/** Every owned card the backfill speaks for, whether as its own row or inside a summary. */
const cardsCovered = (s: CollectionState) =>
  filledOf(s)
    .filter((e) => e.kind === 'added')
    .flatMap((e) => e.summaryKeys ?? [e.slotKey!])
    .sort();

describe('first run', () => {
  it('reconstructs every kind, using stored dates and marking the rest undated', () => {
    const out = applyActivityBackfill(
      collection(owning([1, 2], { extras: { [slot(3)]: 2 }, sealed: { '9': 1 }, myPrices: { [slot(1)]: 3.5 } }), [], {
        bulk: [
          { id: 'b1', setId: 'sv1', setName: 'SV', slotKey: slot(4), cardId: 'sv1-0004', cardName: 'Charmander', localId: '4', variantLabel: 'Normal', qty: 2, addedAt: 1_700_000_000_000, updatedAt: 1 },
        ],
        expenses: [{ id: 'e1', amount: 12, date: '2024-06-01', setId: 'sv1', note: 'box' }],
      }),
      100,
    );
    const kinds = filledOf(out).map((e) => e.kind).sort();
    expect(kinds).toEqual(['added', 'added', 'bulk_added', 'expense_added', 'extras_added', 'price_set', 'sealed_added']);
    expect(out.activity?.find((e) => e.kind === 'bulk_added')).toMatchObject({ at: 1_700_000_000_000, undated: undefined });
    expect(out.activity?.find((e) => e.kind === 'added')).toMatchObject({ at: BEFORE_TRACKING_AT, undated: true });
    expect(out.activityBackfilledAt).toBe(100);
    expect(applyActivityBackfill(out, 200)).toBe(out);
  });

  it('adds nothing for cards the log already covers (the 5-of-5 case)', () => {
    const out = applyActivityBackfill(collection(owning(range(5)), addedReal(5)));
    expect(filledOf(out)).toEqual([]);
    expect(out.activity).toEqual(addedReal(5));
  });

  it('counts a purchase as covering the card, but only in that copy', () => {
    const sc = owning([1]);
    sc.copies.push({ id: 'c2', name: 'Copy 2' });
    sc.owned.c2 = { [slot(1)]: { c: 'NM' } };
    const out = applyActivityBackfill(collection(sc, [real('p', { kind: 'purchase', slotKey: slot(1) })]));
    expect(filledOf(out).map((e) => e.copyId)).toEqual(['c2']);
  });

  it('skips extras, bulk, sealed, prices and expenses that have real entries', () => {
    const out = applyActivityBackfill(
      collection(
        owning([], { extras: { [slot(1)]: 3 }, sealed: { '9': 2 }, myPrices: { [slot(1)]: 5 } }),
        [
          real('x', { kind: 'extras_updated', slotKey: slot(1) }),
          real('s', { kind: 'sealed_added', sealedId: '9' }),
          real('m', { kind: 'price_set', slotKey: slot(1) }),
          real('b', { kind: 'bulk_added', slotKey: slot(2) }),
          real('e', { kind: 'expense_added', expenseId: 'e1', setId: '' }),
        ],
        {
          bulk: [{ id: 'b1', setId: 'sv1', setName: 'SV', slotKey: slot(2), cardId: 'x', cardName: 'X', localId: '2', variantLabel: 'Normal', qty: 1, addedAt: 5, updatedAt: 5 }],
          expenses: [{ id: 'e1', amount: 1, date: '2024-06-01', setId: null }],
        },
      ),
    );
    expect(filledOf(out)).toEqual([]);
  });

  it('recognises a real entry logged under a slot key that was later renamed', () => {
    const sc = owning([]);
    sc.owned.c1 = { 'sv1-1|normal': { c: 'NM' }, 'sv1-1|reverse': { c: 'NM' } };
    const out = applyActivityBackfill(collection(sc, [real('a', { slotKey: 'sv1-1|normal.anniversary' })]));
    expect(filledOf(out).map((e) => e.slotKey)).toEqual(['sv1-1|reverse']);
  });
});

describe('size cap', () => {
  it.each([1000, 1200, 1400, 2000])('keeps all 300 unrelated real entries with %i owned cards', (cards) => {
    const live = unrelated(300);
    const out = applyActivityBackfill(collection(owning(range(cards)), live));
    expect(realOf(out)).toEqual(live);
    expect(out.activity!.length).toBeLessThanOrEqual(MAX_ACTIVITY_ENTRIES);
    expect(cardsCovered(out)).toEqual(range(cards).map(slot));
    const rows = filledOf(out);
    if (cards <= 1200) expect(rows).toHaveLength(cards);
    else expect(rows.map((e) => e.cardName)).toEqual([`${cards.toLocaleString('en-US')} cards owned before tracking began`]);
  });

  it.each([1400, 2000])('with %i owned cards, 300 of them already logged, covers exactly the other cards', (cards) => {
    const live = addedReal(300);
    const out = applyActivityBackfill(collection(owning(range(cards)), live));
    expect(realOf(out)).toEqual(live);
    expect(cardsCovered(out)).toEqual(range(cards - 300, 300).map(slot));
    expect(filledOf(out)).toHaveLength(cards === 1400 ? 1100 : 1);
  });

  it('summarises per set and copy, keeping other rows separate while they fit', () => {
    const sc = owning(range(900), { extras: { [slot(1)]: 2 } });
    sc.copies.push({ id: 'c2', name: 'Copy 2' });
    sc.owned.c2 = Object.fromEntries(range(700).map((i) => [slot(i), { c: 'NM' as const }]));
    const out = applyActivityBackfill({ ...collection(sc), sets: { sv1: sc, sv2: owning(range(100)) } });
    expect(filledOf(out).map((e) => [e.setId, e.copyName, e.kind, e.summaryKeys?.length])).toEqual([
      ['sv1', 'Copy 1', 'added', 900],
      ['sv1', 'Copy 2', 'added', 700],
      ['sv1', undefined, 'extras_added', undefined],
      ['sv2', 'Copy 1', 'added', 100],
    ]);
  });

  it('adds nothing when real entries already fill the log', () => {
    const live = unrelated(MAX_ACTIVITY_ENTRIES);
    expect(applyActivityBackfill(collection(owning(range(50)), live)).activity).toEqual(live);
  });

  it('gives way to later real activity: rows, then a summary, then nothing, never a real entry', () => {
    let s = applyActivityBackfill(collection(owning(range(1200)), unrelated(300)));
    expect(s.activity).toHaveLength(MAX_ACTIVITY_ENTRIES);
    const expected = unrelated(300);
    const append = (n: number) => {
      for (const e of unrelated(n, expected.length)) {
        expected.push(e);
        s = { ...s, activity: reduceActivity(s.activity!, { type: 'append', entry: e }) };
      }
    };
    append(1);
    expect(realOf(s)).toEqual(expected);
    expect(filledOf(s)).toHaveLength(1);
    expect(cardsCovered(s)).toHaveLength(1200);
    append(1198);
    expect(realOf(s)).toEqual(expected);
    expect(filledOf(s)).toHaveLength(1);
    append(1);
    expect(realOf(s)).toEqual(expected);
    expect(s.activity).toHaveLength(MAX_ACTIVITY_ENTRIES);
    expect(filledOf(s)).toEqual([]);
  });
});

describe('sync merge', () => {
  /** What an app version without backfill writes back: it drops the flag it doesn't know. */
  const viaOldApp = (s: CollectionState): CollectionState => normalize({ ...structuredClone(s), activityBackfilledAt: undefined });

  it('keeps every real entry from both copies, in either direction', () => {
    const a = applyActivityBackfill(collection(owning(range(1200)), unrelated(300, 0, 'a')), 1);
    const b = applyActivityBackfill(collection(owning(range(1200)), unrelated(500, 0, 'b')), 2);
    for (const out of [mergeForSync(a, b), mergeForSync(b, a)]) {
      expect(ids(realOf(out))).toEqual(ids([...realOf(a), ...realOf(b)]));
      expect(out.activity!.length).toBeLessThanOrEqual(MAX_ACTIVITY_ENTRIES);
      expect(cardsCovered(out)).toEqual(range(1200).map(slot));
      expect(ids(mergeForSync(out, a).activity!)).toEqual(ids(out.activity!));
      expect(ids(mergeForSync(b, out).activity!)).toEqual(ids(out.activity!));
    }
  });

  it('does not let dated backfill rows push out older real entries', () => {
    const expenses = range(1400).map((i) => ({ id: `e${i}`, amount: 1, date: '2030-01-01', setId: null }));
    const a = applyActivityBackfill(collection(owning([]), unrelated(50, 0, 'a'), { expenses }));
    const b = applyActivityBackfill(collection(owning([]), unrelated(900, 0, 'b'), { expenses }));
    expect(realOf(mergeForSync(a, b))).toHaveLength(950);
  });

  it('drops a backfilled card once the other copy has the real entry, as a row or inside a summary', () => {
    for (const cards of [20, 2000]) {
      const a = applyActivityBackfill(collection(owning(range(cards))));
      const b = applyActivityBackfill(collection(owning(range(cards)), addedReal(5)));
      for (const out of [mergeForSync(a, b), mergeForSync(b, a)]) {
        expect(realOf(out)).toHaveLength(5);
        expect(cardsCovered(out)).toEqual(range(cards - 5, 5).map(slot));
      }
    }
  });

  it('keeps the backfilled row of a card that was removed later, and re-added', () => {
    const base = applyActivityBackfill(collection(owning([1])));
    const removed = { ...base, activity: [...base.activity!, real('r', { kind: 'removed', slotKey: slot(1), at: T0 })] };
    const readded = { ...removed, activity: [...removed.activity, real('a', { slotKey: slot(1), at: T0 + 1 })] };
    expect(filledOf(mergeForSync(readded, base))).toHaveLength(1);
    expect(filledOf(mergeForSync(base, removed))).toHaveLength(1);
  });

  it('combines a summary on one copy with single rows on the other without listing a card twice', () => {
    const a = applyActivityBackfill(collection(owning(range(1400)), unrelated(300)));
    const b = applyActivityBackfill(collection(owning(range(1000, 500))));
    const out = mergeForSync(a, b);
    expect(filledOf(out)).toHaveLength(1);
    expect(cardsCovered(out)).toEqual(range(1500).map(slot));
    expect(filledOf(out)[0].cardName).toBe('1,500 cards owned before tracking began');
  });

  it('runs again safely after an older app version drops the flag', () => {
    for (const cards of [50, 2000]) {
      const first = applyActivityBackfill(collection(owning(range(cards)), addedReal(20)), 1);
      const again = applyActivityBackfill(viaOldApp(first), 2);
      expect(again.activity).toEqual(viaOldApp(first).activity);
      expect(mergeForSync(first, viaOldApp(first)).activityBackfilledAt).toBeUndefined();
    }
  });

  it('puts backfilled rows first, where older app versions trim', () => {
    const out = mergeActivityLogs(applyActivityBackfill(collection(owning(range(3)))).activity!, unrelated(3));
    expect(out.map((e) => !!e.backfilled)).toEqual([true, true, true, false, false, false]);
  });
});

describe('importing a backup', () => {
  it('keeps both sides’ real entries and backfills cards from a backup made before this feature', () => {
    const current = applyActivityBackfill(collection(owning(range(1000)), unrelated(400, 0, 'a')));
    const backup = collection(owning(range(1000, 200)), unrelated(400, 0, 'b'));
    const merged = applyActivityBackfill(mergeCollections(current, backup));
    expect(realOf(merged)).toHaveLength(800);
    expect(cardsCovered(merged)).toEqual(range(1200).map(slot));
  });
});

describe('through the store', () => {
  class MemoryAdapter implements PersistenceAdapter {
    readonly name = 'memory';
    data: string | null = null;
    async load() {
      return this.data ? normalize(JSON.parse(this.data)) : null;
    }
    async save(s: CollectionState) {
      this.data = JSON.stringify(s);
    }
  }
  let adapter: MemoryAdapter;
  const reload = async () => {
    await store.setAdapter(adapter);
    await store.initCollection(adapter);
  };

  beforeEach(() => {
    store.setReadOnly(false);
    adapter = new MemoryAdapter();
  });

  it('survives load, edits, reload and a sync with a stale copy', async () => {
    const stale = collection(owning(range(1400)), unrelated(300));
    await adapter.save(stale);
    await store.initCollection(adapter);
    store.setOwned('sv1', 'c1', slot(1400), true);
    store.setOwned('sv1', 'c1', slot(0), false);
    await reload();
    expect(realOf(store.getState())).toHaveLength(302);
    expect(cardsCovered(store.getState())).toHaveLength(1400);

    store.applyRemote(mergeForSync(store.getState(), stale));
    const s = store.getState();
    expect(realOf(s)).toHaveLength(302);
    expect(new Set(s.activity!.map((e) => e.id)).size).toBe(s.activity!.length);
    // Card 1400 was added for real; card 0 was owned before tracking even though it's gone now.
    expect(cardsCovered(s)).toEqual(range(1400).map(slot));
    expect(s.activityBackfilledAt).toBeDefined();
  });

  it('does not backfill an expense that was logged when it was added', async () => {
    await store.initCollection(adapter);
    store.addExpense({ amount: 5, date: '2026-01-01', setId: null });
    const { activityBackfilledAt: _drop, ...old } = store.getState();
    store.applyRemote(old);
    expect(filledOf(store.getState())).toEqual([]);
    expect(realOf(store.getState())).toHaveLength(1);
  });

  it('can mark a purchase placed when the log is exactly full', () => {
    const purchase = real('p', { kind: 'purchase', groupId: 'g', slotKey: slot(1), at: T0 + 99_999 });
    store.applyRemote(collection(owning([1]), [...unrelated(MAX_ACTIVITY_ENTRIES - 1), purchase]));
    expect(store.markActivityPlaced('g')).toBe(true);
    expect(store.undoMarkPlaced('g')).toBe(true);
    expect(store.markActivityPlaced('missing')).toBe(false);
  });
});
