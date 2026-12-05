// Where the collection is saved. Today: this browser's local storage.
// To add cloud sync + login later, implement another PersistenceAdapter (e.g. one that
// talks to a server for a signed-in user) and pass it to `setAdapter` — nothing else changes.
import { emptyCollection, type CollectionState } from './types';

export interface PersistenceAdapter {
  readonly name: string;
  load(): Promise<CollectionState | null>;
  save(state: CollectionState): Promise<void>;
}

const KEY = 'cardvault:collection:v1';
const BACKUP_KEY = 'cardvault:collection:v1:previous';

export class LocalStorageAdapter implements PersistenceAdapter {
  readonly name = 'This device';
  async load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? normalize(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }
  async save(state: CollectionState) {
    const json = JSON.stringify(state);
    try {
      const prev = localStorage.getItem(KEY);
      localStorage.setItem(KEY, json);
      // keep one previous version as a safety net
      if (prev && prev !== json) localStorage.setItem(BACKUP_KEY, prev);
    } catch (e) {
      console.error('Could not save collection', e);
      throw e;
    }
  }
}

/** Fill in missing fields so older/partial data always loads. */
export function normalize(raw: unknown): CollectionState {
  const base = emptyCollection();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<CollectionState>;
  const sets: CollectionState['sets'] = {};
  for (const [id, s] of Object.entries(r.sets ?? {})) {
    if (!s || !Array.isArray(s.copies) || !s.copies.length) continue;
    // (older backups have no sealed products — that's fine)
    sets[id] = {
      copies: s.copies.filter((c) => c && c.id).map((c) => ({ id: String(c.id), name: String(c.name ?? 'Copy') })),
      // Owned cards without a condition are Near Mint (the default since conditions became required).
      owned: Object.fromEntries(
        Object.entries(s.owned ?? {}).map(([copyId, cards]) => [
          copyId,
          Object.fromEntries(Object.entries(cards ?? {}).map(([k, e]) => [k, { ...(e ?? {}), c: e?.c ?? 'NM' }])),
        ]),
      ),
      extras: s.extras ?? {},
      added: Array.isArray(s.added) ? s.added.filter((x) => x && typeof x.key === 'string') : undefined,
      groupOrder: Array.isArray(s.groupOrder) ? s.groupOrder.filter((x) => typeof x === 'string') : undefined,
      groupVisibility: s.groupVisibility && typeof s.groupVisibility === 'object' ? s.groupVisibility : undefined,
      guideRev: typeof s.guideRev === 'number' ? s.guideRev : undefined,
      sealed: s.sealed && typeof s.sealed === 'object' ? s.sealed : undefined,
      myPrices: s.myPrices && typeof s.myPrices === 'object' ? s.myPrices : undefined,
      sealedCustom: Array.isArray(s.sealedCustom) ? s.sealedCustom.filter((x) => x && x.id && x.name) : undefined,
      updatedAt: s.updatedAt ?? Date.now(),
    };
  }
  return {
    schema: 1,
    sets,
    expenses: Array.isArray(r.expenses) ? r.expenses.filter((e) => e && typeof e.amount === 'number') : [],
    snapshots: Array.isArray(r.snapshots) ? r.snapshots : [],
    settings: { ...base.settings, ...(r.settings ?? {}) },
    deletedExpenseIds: Array.isArray(r.deletedExpenseIds) ? r.deletedExpenseIds.filter((x) => typeof x === 'string') : undefined,
    updatedAt: r.updatedAt ?? Date.now(),
  };
}
