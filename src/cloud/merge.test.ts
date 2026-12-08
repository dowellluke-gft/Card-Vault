import { describe, expect, it } from 'vitest';
import { emptyCollection, type CollectionState, type SetCollection } from '../store/types';
import { isEmptyCollection, mergeForSync } from './merge';

function setAt(updatedAt: number, owned: SetCollection['owned'] = { c1: { 'a|n': { c: 'NM' } } }): SetCollection {
  return { copies: [{ id: 'c1', name: 'Copy 1' }], owned, extras: {}, updatedAt };
}

describe('mergeForSync', () => {
  it('keeps the newer side per set', () => {
    const local: CollectionState = {
      ...emptyCollection(),
      sets: { sv1: setAt(200), sv2: setAt(50) },
      updatedAt: 200,
    };
    const remote: CollectionState = {
      ...emptyCollection(),
      sets: { sv1: setAt(100), sv2: setAt(150, { c1: { 'b|n': { c: 'LP' } } }) },
      updatedAt: 150,
    };
    const out = mergeForSync(local, remote);
    expect(out.sets.sv1.updatedAt).toBe(200);
    expect(out.sets.sv1.owned.c1['a|n']).toEqual({ c: 'NM' });
    expect(out.sets.sv2.updatedAt).toBe(150);
    expect(out.sets.sv2.owned.c1['b|n']).toEqual({ c: 'LP' });
  });

  it('merges expenses and respects deletedExpenseIds', () => {
    const local: CollectionState = {
      ...emptyCollection(),
      expenses: [
        { id: 'e1', amount: 10, date: '2026-01-01', setId: null },
        { id: 'e2', amount: 20, date: '2026-01-02', setId: null, note: 'local edit' },
      ],
      deletedExpenseIds: ['e3'],
      updatedAt: 2,
    };
    const remote: CollectionState = {
      ...emptyCollection(),
      expenses: [
        { id: 'e2', amount: 5, date: '2026-01-02', setId: null, note: 'remote' },
        { id: 'e3', amount: 99, date: '2026-01-03', setId: null },
      ],
      deletedExpenseIds: [],
      updatedAt: 1,
    };
    const out = mergeForSync(local, remote);
    expect(out.expenses.map((e) => e.id).sort()).toEqual(['e1', 'e2']);
    expect(out.expenses.find((e) => e.id === 'e2')?.note).toBe('local edit');
    expect(out.deletedExpenseIds).toContain('e3');
  });

  it('dedupes snapshots by set and calendar day, keeping the later point', () => {
    const day = new Date('2026-06-01T12:00:00Z').getTime();
    const later = new Date('2026-06-01T18:00:00Z').getTime();
    const local: CollectionState = {
      ...emptyCollection(),
      snapshots: [{ at: later, setId: 'sv1', valueOwned: 20, completeValue: 100, costToComplete: 80, ownedCount: 2, totalCount: 10 }],
      updatedAt: 2,
    };
    const remote: CollectionState = {
      ...emptyCollection(),
      snapshots: [{ at: day, setId: 'sv1', valueOwned: 10, completeValue: 100, costToComplete: 90, ownedCount: 1, totalCount: 10 }],
      updatedAt: 1,
    };
    const out = mergeForSync(local, remote);
    expect(out.snapshots).toHaveLength(1);
    expect(out.snapshots[0].valueOwned).toBe(20);
  });

  it('takes settings from the newer collection', () => {
    const local: CollectionState = { ...emptyCollection(), settings: { layout: '4x4', order: 'section' }, updatedAt: 10 };
    const remote: CollectionState = { ...emptyCollection(), settings: { layout: '2x2', order: 'card' }, updatedAt: 5 };
    expect(mergeForSync(local, remote).settings.layout).toBe('4x4');
  });

  it('unions activity events by id', () => {
    const local: CollectionState = {
      ...emptyCollection(),
      activity: [
        {
          id: 'a1',
          groupId: 'g1',
          at: 2,
          kind: 'purchase',
          setId: 'sv1',
          setName: 'SV',
          slotKey: 'a|n',
          cardName: 'A',
          localId: '1',
          variantLabel: 'Normal',
          copyId: 'c1',
          copyName: 'Copy 1',
        },
      ],
      updatedAt: 2,
    };
    const remote: CollectionState = {
      ...emptyCollection(),
      activity: [
        {
          id: 'a2',
          groupId: 'g2',
          at: 1,
          kind: 'added',
          setId: 'sv1',
          setName: 'SV',
          slotKey: 'b|n',
          cardName: 'B',
          localId: '2',
          variantLabel: 'Normal',
          copyId: 'c1',
          copyName: 'Copy 1',
        },
      ],
      updatedAt: 1,
    };
    const out = mergeForSync(local, remote);
    expect(out.activity?.map((e) => e.id).sort()).toEqual(['a1', 'a2']);
  });

  it('keeps the newer bulk row and does not restore a deleted one', () => {
    const row = {
      id: 'b1',
      setId: 'sv1',
      setName: 'SV',
      slotKey: 'a|n',
      cardId: 'a',
      cardName: 'A',
      localId: '1',
      variantLabel: 'Normal',
      qty: 1,
      addedAt: 1,
      updatedAt: 1,
    };
    const local: CollectionState = { ...emptyCollection(), bulk: [{ ...row, qty: 3, updatedAt: 20 }], updatedAt: 20 };
    const remote: CollectionState = { ...emptyCollection(), bulk: [row], updatedAt: 5 };
    expect(mergeForSync(local, remote).bulk?.[0].qty).toBe(3);

    const deleted: CollectionState = { ...emptyCollection(), bulk: [], deletedBulkIds: ['b1'], updatedAt: 30 };
    expect(mergeForSync(deleted, remote).bulk).toBeUndefined();
    expect(mergeForSync(deleted, remote).deletedBulkIds).toContain('b1');
  });
});

describe('isEmptyCollection', () => {
  it('is true for a fresh collection', () => {
    expect(isEmptyCollection(emptyCollection())).toBe(true);
  });

  it('is false when bulk has cards', () => {
    expect(
      isEmptyCollection({
        ...emptyCollection(),
        bulk: [
          {
            id: 'b1',
            setId: 'sv1',
            setName: 'SV',
            slotKey: 'a|n',
            cardId: 'a',
            cardName: 'A',
            localId: '1',
            variantLabel: 'Normal',
            qty: 1,
            addedAt: 1,
            updatedAt: 1,
          },
        ],
      }),
    ).toBe(false);
  });

  it('is false when a set has owned cards or sealed stock', () => {
    expect(isEmptyCollection({ ...emptyCollection(), sets: { sv1: setAt(1) } })).toBe(false);
    expect(
      isEmptyCollection({
        ...emptyCollection(),
        sets: { sv1: { copies: [{ id: 'c1', name: 'Copy 1' }], owned: {}, extras: {}, sealed: { '1': 2 }, updatedAt: 1 } },
      }),
    ).toBe(false);
  });
});
