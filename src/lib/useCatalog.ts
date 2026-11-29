import { useEffect, useSyncExternalStore } from 'react';
import { catalogIsStale, fetchCatalog, fillReleaseDates, loadCachedCatalog } from '../data/catalog';
import type { Catalog } from '../data/types';

interface CatalogState {
  catalog?: Catalog;
  loading: boolean;
  error?: string;
}

let state: CatalogState = { loading: true };
const listeners = new Set<() => void>();
const emit = (s: Partial<CatalogState>) => {
  state = { ...state, ...s };
  listeners.forEach((l) => l());
};

let started = false;
async function start(force = false) {
  if (started && !force) return;
  started = true;
  const cached = await loadCachedCatalog();
  if (cached) emit({ catalog: cached, loading: false });
  if (force || catalogIsStale(cached)) {
    try {
      emit({ loading: !cached });
      const fresh = await fetchCatalog();
      emit({ catalog: fresh, loading: false, error: undefined });
    } catch (e) {
      emit({ loading: false, error: cached ? undefined : `Couldn't load the set list (${(e as Error).message}). Check your internet connection and reload.` });
    }
  }
  if (state.catalog) fillReleaseDates(state.catalog, (c) => emit({ catalog: c })).catch(() => {});
}

export function refreshCatalog() {
  return start(true);
}

export function useCatalog(): CatalogState {
  useEffect(() => {
    start();
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
