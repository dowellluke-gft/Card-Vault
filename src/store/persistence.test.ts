import { describe, expect, it } from 'vitest';
import { normalize } from './persistence';

describe('normalize', () => {
  it('returns an empty collection for non-objects', () => {
    expect(normalize(null).sets).toEqual({});
    expect(normalize('x').expenses).toEqual([]);
  });

  it('drops sets without copies and fills owned condition defaults', () => {
    const out = normalize({
      sets: {
        bad: { copies: [], owned: {}, extras: {} },
        ok: {
          copies: [{ id: 'c1', name: 'Main' }],
          owned: { c1: { 'a|n': {} } },
          extras: { 'b|n': 2 },
        },
      },
      expenses: [{ id: 'e1', amount: 1, date: '2026-01-01', setId: null }, { id: 'bad' }],
      settings: { layout: '4x4' },
    });
    expect(Object.keys(out.sets)).toEqual(['ok']);
    expect(out.sets.ok.owned.c1['a|n']).toEqual({ c: 'NM' });
    expect(out.sets.ok.extras['b|n']).toBe(2);
    expect(out.expenses).toHaveLength(1);
    expect(out.settings.layout).toBe('4x4');
    expect(out.settings.order).toBe('card');
    expect(out.schema).toBe(1);
    expect(out.activity).toEqual([]);
    expect(out.bulk).toBeUndefined();
  });

  it('keeps sealed, myPrices and added cards when present', () => {
    const out = normalize({
      sets: {
        sv1: {
          copies: [{ id: 'c1' }],
          owned: {},
          extras: {},
          sealed: { '9': 1 },
          myPrices: { 'a|n': 3.5 },
          added: [{ key: 'x|custom', cardId: 'x', localId: '1', name: 'Custom', rarity: 'Promo', variantKey: 'custom', variantLabel: 'Normal', price: 1, promo: true, section: 3, sort: 0 }],
          sealedCustom: [{ id: 'sc1', name: 'ETB', price: 40, qty: 1 }],
        },
      },
    });
    expect(out.sets.sv1.sealed).toEqual({ '9': 1 });
    expect(out.sets.sv1.myPrices).toEqual({ 'a|n': 3.5 });
    expect(out.sets.sv1.added?.[0].key).toBe('x|custom');
    expect(out.sets.sv1.sealedCustom?.[0].name).toBe('ETB');
  });

  it('keeps activity log and shoppingDismissed', () => {
    const out = normalize({
      sets: {
        sv1: {
          copies: [{ id: 'c1', name: 'Copy 1' }],
          owned: {},
          extras: {},
          shoppingDismissed: { 'a|n': true },
        },
      },
      activity: [
        {
          id: 'e1',
          groupId: 'g1',
          at: 1,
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
        { id: 'bad' },
      ],
    });
    expect(out.sets.sv1.shoppingDismissed).toEqual({ 'a|n': true });
    expect(out.activity).toHaveLength(1);
    expect(out.activity?.[0].kind).toBe('purchase');
  });

  it('keeps a valid binderColor and drops invalid ones', () => {
    const out = normalize({
      sets: {
        ok: {
          copies: [{ id: 'c1', name: 'Copy 1' }],
          owned: {},
          extras: {},
          binderColor: '#8B1E24',
        },
        bad: {
          copies: [{ id: 'c1', name: 'Copy 1' }],
          owned: {},
          extras: {},
          binderColor: 'not-a-color',
        },
      },
    });
    expect(out.sets.ok.binderColor).toBe('#8b1e24');
    expect(out.sets.bad.binderColor).toBeUndefined();
  });

  it('keeps bulk rows and drops incomplete ones', () => {
    const out = normalize({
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
          qty: 2,
          addedAt: 5,
          updatedAt: 6,
          conditionNote: 'LP',
        },
        { id: 'bad' },
      ],
      deletedBulkIds: ['b0', 3],
    });
    expect(out.bulk).toHaveLength(1);
    expect(out.bulk?.[0].conditionNote).toBe('LP');
    expect(out.deletedBulkIds).toEqual(['b0']);
  });
});
