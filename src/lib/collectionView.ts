// Collection screen layout: binder pages vs compact list. Remembered per device.
import { useSyncExternalStore } from 'react';

export type CollectionViewMode = 'binder' | 'list';

const KEY = 'cardvault:collection-view';

function read(): CollectionViewMode {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === 'list' || raw === 'binder') return raw;
  } catch {
    /* private mode / quota */
  }
  return 'binder';
}

let mode: CollectionViewMode = read();

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function collectionViewMode(): CollectionViewMode {
  return mode;
}

export function setCollectionViewMode(next: CollectionViewMode) {
  if (next !== 'binder' && next !== 'list') return;
  if (mode === next) return;
  mode = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* private mode / quota */
  }
  emit();
}

export function useCollectionViewMode(): CollectionViewMode {
  return useSyncExternalStore(subscribe, () => mode);
}

/** @internal test helper — reset module state without touching unrelated storage. */
export function _resetCollectionViewForTests(next: CollectionViewMode = 'binder') {
  mode = next;
  try {
    if (next === 'binder') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    /* ignore */
  }
  emit();
}
