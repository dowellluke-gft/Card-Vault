import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetCollectionViewForTests,
  collectionViewMode,
  setCollectionViewMode,
} from './collectionView';

function installMemoryStorage() {
  const store = new Map<string, string>();
  const memory = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  vi.stubGlobal('localStorage', memory);
  return memory;
}

beforeEach(() => {
  installMemoryStorage();
  _resetCollectionViewForTests('binder');
});

afterEach(() => {
  _resetCollectionViewForTests('binder');
  vi.unstubAllGlobals();
});

describe('collectionViewMode', () => {
  it('defaults to binder', () => {
    expect(collectionViewMode()).toBe('binder');
  });

  it('persists list choice in localStorage', () => {
    setCollectionViewMode('list');
    expect(collectionViewMode()).toBe('list');
    expect(localStorage.getItem('cardvault:collection-view')).toBe('list');
  });

  it('can switch back to binder', () => {
    setCollectionViewMode('list');
    setCollectionViewMode('binder');
    expect(collectionViewMode()).toBe('binder');
    expect(localStorage.getItem('cardvault:collection-view')).toBe('binder');
  });
});
