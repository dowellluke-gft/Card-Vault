import { beforeEach, describe, expect, it } from 'vitest';
import { applyRemote, getState, migrateSlotKeys, setAdapter, setReadOnly } from './collection';
import type { PersistenceAdapter } from './persistence';
import { emptyCollection, type CollectionState } from './types';

class MemoryAdapter implements PersistenceAdapter {
  readonly name = 'memory';
  data: CollectionState | null = null;
  async load() {
    return this.data;
  }
  async save(state: CollectionState) {
    this.data = structuredClone(state);
  }
}

function seed(ownedKey: string, extrasKey?: string) {
  const state: CollectionState = {
    ...emptyCollection(),
    sets: {
      sv1: {
        copies: [{ id: 'c1', name: 'Copy 1' }],
        owned: { c1: { [ownedKey]: { c: 'LP' } } },
        extras: extrasKey ? { [extrasKey]: 2 } : {},
        updatedAt: 1,
      },
    },
    updatedAt: 1,
  };
  applyRemote(state);
}

describe('migrateSlotKeys', () => {
  beforeEach(async () => {
    setReadOnly(false);
    await setAdapter(new MemoryAdapter());
    applyRemote(emptyCollection());
  });

  it('strips set-wide stamp segments from owned keys', () => {
    seed('sv1-1|reverse.staff');
    migrateSlotKeys('sv1', new Set(['sv1-1|reverse']), ['staff']);
    expect(getState().sets.sv1.owned.c1['sv1-1|reverse']).toEqual({ c: 'LP' });
    expect(getState().sets.sv1.owned.c1['sv1-1|reverse.staff']).toBeUndefined();
  });

  it('maps pending promo placeholders to the card first printing', () => {
    seed('sv1-9|pending');
    migrateSlotKeys('sv1', new Set(['sv1-9|n', 'sv1-9|reverse']));
    expect(getState().sets.sv1.owned.c1['sv1-9|n']).toEqual({ c: 'LP' });
    expect(getState().sets.sv1.owned.c1['sv1-9|pending']).toBeUndefined();
  });

  it('merges extras onto the migrated key', () => {
    seed('sv1-1|n', 'sv1-2|reverse.staff');
    migrateSlotKeys('sv1', new Set(['sv1-1|n', 'sv1-2|reverse']), ['staff']);
    expect(getState().sets.sv1.extras['sv1-2|reverse']).toBe(2);
    expect(getState().sets.sv1.extras['sv1-2|reverse.staff']).toBeUndefined();
  });

  it('does nothing for view-only collections', () => {
    seed('sv1-1|reverse.staff');
    setReadOnly(true);
    migrateSlotKeys('sv1', new Set(['sv1-1|reverse']), ['staff']);
    expect(getState().sets.sv1.owned.c1['sv1-1|reverse.staff']).toEqual({ c: 'LP' });
  });
});
