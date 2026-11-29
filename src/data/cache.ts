// Card-data cache on this device (IndexedDB). This holds downloaded set lists,
// card lists and prices — NOT your collection (that lives in src/store).
import { createStore, get, set, del, keys, type UseStore } from 'idb-keyval';

let _store: UseStore | null = null;
/** Opened lazily so a missing/blocked IndexedDB never crashes the app. */
function store(): UseStore {
  if (!_store) _store = createStore('card-vault-cache', 'kv');
  return _store;
}

export async function cacheGet<T>(key: string): Promise<T | undefined> {
  try {
    return (await get(key, store())) as T | undefined;
  } catch {
    return undefined;
  }
}

export async function cacheSet(key: string, value: unknown): Promise<void> {
  try {
    await set(key, value, store());
  } catch {
    /* storage full or unavailable — app still works, just slower */
  }
}

export async function cacheDel(key: string) {
  try {
    await del(key, store());
  } catch {
    /* ignore */
  }
}

export async function cacheKeys(): Promise<string[]> {
  try {
    return (await keys(store())).map(String);
  } catch {
    return [];
  }
}
