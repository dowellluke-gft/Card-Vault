import { describe, expect, it } from 'vitest';
import { emptyCollection, type CollectionState } from './types';
import { BACKUP_FORMAT, ImportError, mergeCollections, parseBackup, summarize } from './backup';

const sample: CollectionState = {
  schema: 1,
  sets: {
    sv1: {
      copies: [{ id: 'c1', name: 'Copy 1' }],
      owned: { c1: { 'sv1-1|n': { c: 'NM' } } },
      extras: { 'sv1-2|n': 1 },
      sealed: { '100': 2 },
      updatedAt: 1,
    },
  },
  expenses: [{ id: 'e1', amount: 12.5, date: '2026-03-01', setId: 'sv1', note: 'booster' }],
  snapshots: [],
  settings: { layout: '3x3', order: 'card' },
  updatedAt: 1,
};

describe('parseBackup', () => {
  it('reads a Card Vault JSON backup', () => {
    const text = JSON.stringify({ format: BACKUP_FORMAT, version: 1, collection: sample });
    const out = parseBackup(text, 'backup.json');
    expect(out.sets.sv1.owned.c1['sv1-1|n']).toEqual({ c: 'NM' });
    expect(out.expenses).toHaveLength(1);
  });

  it('reads a bare collection JSON object', () => {
    const out = parseBackup(JSON.stringify(sample), 'collection.json');
    expect(Object.keys(out.sets)).toEqual(['sv1']);
  });

  it('rejects unrelated JSON', () => {
    expect(() => parseBackup('{"hello":1}', 'x.json')).toThrow(ImportError);
  });

  it('parses a Card Vault CSV export', () => {
    const csv = [
      'Record,Set ID,Set name,Copy ID,Copy name,Card ID,Number,Card name,Variant key,Variant,Condition,Quantity,Date,Amount,Note',
      'copy,sv1,Scarlet,c1,Copy 1,,,,,,,,,',
      'card,sv1,Scarlet,c1,Copy 1,sv1-1,1,Sprigatito,n,Normal,NM,1,,,',
      'extra,sv1,Scarlet,,Extras,sv1-2,2,Fuecoco,n,Normal,,3,,,',
      'sealed,sv1,Scarlet,,,100,,Booster Box,,,,2,,,',
      'expense,sv1,Scarlet,,,,,,,,,,2026-03-01,12.5,booster',
    ].join('\n');
    const out = parseBackup(csv, 'backup.csv');
    expect(out.sets.sv1.copies[0].id).toBe('c1');
    expect(out.sets.sv1.owned.c1['sv1-1|n']).toEqual({ c: 'NM' });
    expect(out.sets.sv1.extras['sv1-2|n']).toBe(3);
    expect(out.sets.sv1.sealed?.['100']).toBe(2);
    expect(out.expenses[0].amount).toBe(12.5);
  });

  it('rejects CSV missing required columns', () => {
    expect(() => parseBackup('A,B\n1,2', 'bad.csv')).toThrow(ImportError);
  });
});

describe('mergeCollections', () => {
  it('unions owned cards and takes the max extras', () => {
    const current: CollectionState = {
      ...emptyCollection(),
      sets: {
        sv1: {
          copies: [{ id: 'c1', name: 'Copy 1' }],
          owned: { c1: { 'a|n': { c: 'NM' } } },
          extras: { 'x|n': 1 },
          updatedAt: 1,
        },
      },
    };
    const incoming: CollectionState = {
      ...emptyCollection(),
      sets: {
        sv1: {
          copies: [{ id: 'c1', name: 'Copy 1' }],
          owned: { c1: { 'b|n': { c: 'LP' } } },
          extras: { 'x|n': 4 },
          updatedAt: 2,
        },
      },
    };
    const out = mergeCollections(current, incoming);
    expect(out.sets.sv1.owned.c1).toMatchObject({ 'a|n': { c: 'NM' }, 'b|n': { c: 'LP' } });
    expect(out.sets.sv1.extras['x|n']).toBe(4);
  });

  it('skips duplicate expenses by id or signature', () => {
    const current: CollectionState = {
      ...emptyCollection(),
      expenses: [{ id: 'e1', amount: 10, date: '2026-01-01', setId: null, note: 'a' }],
    };
    const incoming: CollectionState = {
      ...emptyCollection(),
      expenses: [
        { id: 'e1', amount: 10, date: '2026-01-01', setId: null, note: 'a' },
        { id: 'e2', amount: 10, date: '2026-01-01', setId: null, note: 'a' },
        { id: 'e3', amount: 11, date: '2026-01-02', setId: null },
      ],
    };
    const out = mergeCollections(current, incoming);
    expect(out.expenses.map((e) => e.id)).toEqual(['e1', 'e3']);
  });
});

describe('summarize', () => {
  it('counts cards, extras, sealed and spend', () => {
    expect(summarize(sample)).toEqual({
      sets: 1,
      cards: 1,
      copies: 1,
      extras: 1,
      sealed: 2,
      expenses: 1,
      spent: 12.5,
    });
  });
});
