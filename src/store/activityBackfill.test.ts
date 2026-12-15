import { describe, expect, it } from 'vitest';
import { emptyCollection } from './types';
import { applyActivityBackfill, BEFORE_TRACKING_AT, previewActivityBackfill } from './activityBackfill';

describe('activityBackfill', () => {
  it('reconstructs owned, extras, bulk, expenses with deterministic ids', () => {
    const state = {
      ...emptyCollection(),
      sets: {
        sv1: {
          copies: [
            { id: 'c1', name: 'Copy 1' },
            { id: 'c2', name: 'Copy 2' },
          ],
          owned: { c1: { 'a|n': { c: 'NM' as const } }, c2: { 'a|n': { c: 'LP' as const } } },
          extras: { 'b|n': 2 },
          sealed: { '9': 1 },
          myPrices: { 'a|n': 3.5 },
          updatedAt: 1,
        },
      },
      bulk: [
        {
          id: 'b1',
          setId: 'sv1',
          setName: 'SV',
          slotKey: 'c|n',
          cardId: 'c',
          cardName: 'Charmander',
          localId: '4',
          variantLabel: 'Normal',
          qty: 2,
          addedAt: 1_700_000_000_000,
          updatedAt: 1_700_000_000_000,
        },
      ],
      expenses: [{ id: 'e1', amount: 12, date: '2024-06-01', setId: 'sv1', note: 'box' }],
    };

    const preview = previewActivityBackfill(state);
    expect(preview.noop).toBe(false);
    expect(preview.counts.added).toBe(2);
    expect(preview.counts.extras_added).toBe(1);
    expect(preview.counts.bulk_added).toBe(1);
    expect(preview.counts.expense_added).toBe(1);
    expect(preview.counts.sealed_added).toBe(1);
    expect(preview.counts.price_set).toBe(1);
    expect(preview.entries.every((e) => e.backfilled)).toBe(true);
    expect(preview.entries.find((e) => e.kind === 'bulk_added')?.at).toBe(1_700_000_000_000);
    expect(preview.entries.find((e) => e.kind === 'added')?.at).toBe(BEFORE_TRACKING_AT);
    expect(preview.entries.find((e) => e.kind === 'added')?.undated).toBe(true);

    const once = applyActivityBackfill(state, 100);
    expect(once.activityBackfilledAt).toBe(100);
    expect(once.activity?.length).toBe(preview.entries.length);

    const twice = applyActivityBackfill(once, 200);
    expect(twice).toBe(once); // flag short-circuits
    expect(previewActivityBackfill(once).noop).toBe(true); // ids already present
  });

  it('skips ids already in the live log', () => {
    const state = {
      ...emptyCollection(),
      sets: {
        sv1: {
          copies: [{ id: 'c1', name: 'Copy 1' }],
          owned: { c1: { 'a|n': { c: 'NM' as const } } },
          extras: {},
          updatedAt: 1,
        },
      },
      activity: [
        {
          id: 'bf:owned:sv1:c1:a|n',
          groupId: 'bf:owned:sv1:c1:a|n',
          at: 99,
          kind: 'added' as const,
          setId: 'sv1',
          setName: 'SV',
          slotKey: 'a|n',
        },
      ],
    };
    expect(previewActivityBackfill(state).counts.added ?? 0).toBe(0);
  });
});
