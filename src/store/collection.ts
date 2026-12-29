// The collection store: one source of truth, saved automatically after every change.
import { useSyncExternalStore } from 'react';
import { LocalStorageAdapter, type PersistenceAdapter } from './persistence';
import type { Slot } from '../data/types';
import { GUIDE_LAYOUT_REV } from './binderSlots';
import { RENAMED_CARDS } from '../data/setPromos';
import {
  emptyCollection,
  MAX_COPIES,
  type CollectionState,
  type Condition,
  type CopyInfo,
  type Expense,
  type Layout,
  type BinderOrder,
  type BulkEntry,
  type CustomSealed,
  type SetCollection,
  type Snapshot,
} from './types';
import { addBulk, emptyBulkLists, removeBulk, setBulkNote, setBulkQuantity, type BulkChange, type BulkDraft } from './bulk';
import {
  reduceActivity,
  latestByGroup,
  type ActivityCardMeta,
  type ActivityEntry,
  type ActivityKind,
} from './activity';
import { applyActivityBackfill } from './activityBackfill';
import { firstAvailableCopy } from './purchase';

/** Every owned card has a condition; new ones start as Near Mint. */
export const DEFAULT_CONDITION: Condition = 'NM';

let adapter: PersistenceAdapter = new LocalStorageAdapter();
let state: CollectionState = emptyCollection();
let ready = false;
let saveError: string | null = null;
const listeners = new Set<() => void>();

const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

function emit() {
  listeners.forEach((l) => l());
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
}
async function flush() {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  try {
    await adapter.save(state);
    if (saveError) {
      saveError = null;
      emit();
    }
  } catch {
    saveError = "Couldn't save — your browser's storage may be full. Export a backup now.";
    emit();
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    if (saveTimer) adapter.save(state);
  });
}

// ---------- Sync hooks (used by cloud sync; harmless when signed out) ----------

let readOnly = false;
let readOnlyNotice: (() => void) | null = null;
const localChangeListeners = new Set<(s: CollectionState) => void>();

/** Called after every change YOU make (not changes arriving from another device). */
export function onLocalChange(cb: (s: CollectionState) => void) {
  localChangeListeners.add(cb);
  return () => localChangeListeners.delete(cb);
}

/** View-only collections (shared with you as a viewer) ignore edits. */
export function setReadOnly(flag: boolean, onBlocked?: () => void) {
  readOnly = flag;
  readOnlyNotice = onBlocked ?? null;
  emit();
}
export function isReadOnly() {
  return readOnly;
}

/** A newer version arrived from another device: show it, save it locally, but don't send it back. */
export function applyRemote(next: CollectionState) {
  const filled = applyActivityBackfill(next);
  state = filled;
  emit();
  scheduleSave();
}

/** Open a different collection (e.g. after signing in, or switching to one shared with you). */
export async function switchCollection(a: PersistenceAdapter, initial?: CollectionState) {
  await flush();
  adapter = a;
  const loaded = initial ?? (await a.load()) ?? emptyCollection();
  state = applyActivityBackfill(loaded);
  emit();
  scheduleSave();
}

function update(fn: (draft: CollectionState) => CollectionState) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  state = { ...fn(state), updatedAt: Date.now() };
  emit();
  scheduleSave();
  localChangeListeners.forEach((l) => l(state));
}

export async function initCollection(a?: PersistenceAdapter) {
  if (a) adapter = a;
  const loaded = await adapter.load();
  const base = loaded ?? emptyCollection();
  const filled = applyActivityBackfill(base);
  state = filled;
  ready = true;
  emit();
  if (filled !== base) scheduleSave();
}

export function setAdapter(a: PersistenceAdapter) {
  adapter = a;
  return flush();
}

export function getState() {
  return state;
}

export function useCollection(): CollectionState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function useStoreStatus() {
  useCollection();
  return { ready, saveError, adapterName: adapter.name };
}

// ---------- Set & copies ----------

export const defaultSetCollection = (): SetCollection => ({
  copies: [{ id: 'c1', name: 'Copy 1' }],
  owned: {},
  extras: {},
  updatedAt: Date.now(),
});

/** The set's collection, or the default (1 copy) if you haven't touched it yet. */
export function setCollectionOf(s: CollectionState, setId: string): SetCollection {
  return s.sets[setId] ?? defaultSetCollection();
}

function updateSet(setId: string, fn: (sc: SetCollection) => SetCollection) {
  update((s) => ({
    ...s,
    sets: { ...s.sets, [setId]: { ...fn(setCollectionOf(s, setId)), updatedAt: Date.now() } },
  }));
}

function nextCopyId(copies: CopyInfo[]) {
  let n = copies.length + 1;
  const ids = new Set(copies.map((c) => c.id));
  while (ids.has(`c${n}`)) n++;
  return `c${n}`;
}

export function addCopy(setId: string) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const sc = setCollectionOf(s, setId);
    if (sc.copies.length >= MAX_COPIES) return s;
    const names = new Set(sc.copies.map((c) => c.name));
    let n = sc.copies.length + 1;
    while (names.has(`Copy ${n}`)) n++;
    const copy = { id: nextCopyId(sc.copies), name: `Copy ${n}` };
    const id = uid();
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind: 'copy_added',
      setId,
      setName: setId,
      copyId: copy.id,
      copyName: copy.name,
      note: `Added ${copy.name}`,
    };
    return {
      ...s,
      sets: { ...s.sets, [setId]: { ...sc, copies: [...sc.copies, copy], updatedAt: Date.now() } },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}

export function removeCopy(setId: string, copyId: string) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const sc = setCollectionOf(s, setId);
    if (sc.copies.length <= 1) return s;
    const copyName = sc.copies.find((c) => c.id === copyId)?.name;
    const owned = { ...sc.owned };
    delete owned[copyId];
    const id = uid();
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind: 'copy_removed',
      setId,
      setName: setId,
      copyId,
      copyName,
      note: copyName ? `Removed ${copyName}` : 'Removed a copy',
    };
    return {
      ...s,
      sets: {
        ...s.sets,
        [setId]: { ...sc, copies: sc.copies.filter((c) => c.id !== copyId), owned, updatedAt: Date.now() },
      },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}

/** Set how many copies you're building (1–10). Removing only drops the last copies. */
export function setCopyCount(setId: string, count: number) {
  const target = Math.max(1, Math.min(MAX_COPIES, Math.round(count)));
  let sc = setCollectionOf(state, setId);
  while (sc.copies.length < target) {
    addCopy(setId);
    sc = setCollectionOf(state, setId);
  }
  while (sc.copies.length > target) {
    removeCopy(setId, sc.copies[sc.copies.length - 1].id);
    sc = setCollectionOf(state, setId);
  }
}

export function renameCopy(setId: string, copyId: string, name: string) {
  updateSet(setId, (sc) => ({ ...sc, copies: sc.copies.map((c) => (c.id === copyId ? { ...c, name: name.slice(0, 40) } : c)) }));
}

export function copyHasData(sc: SetCollection, copyId: string) {
  return Object.keys(sc.owned[copyId] ?? {}).length > 0;
}

// ---------- Ownership ----------

export function isOwned(sc: SetCollection, copyId: string, slotKey: string) {
  return !!sc.owned[copyId]?.[slotKey];
}

function cardActivityEntry(
  kind: 'added' | 'removed',
  setId: string,
  copyId: string,
  copyName: string | undefined,
  slotKey: string,
  meta?: ActivityCardMeta,
): ActivityEntry {
  const id = uid();
  return {
    id,
    groupId: id,
    at: Date.now(),
    kind,
    setId,
    setName: meta?.setName ?? setId,
    slotKey,
    cardName: meta?.cardName,
    localId: meta?.localId,
    variantLabel: meta?.variantLabel,
    rarity: meta?.rarity,
    price: meta?.price,
    copyId,
    copyName,
    page: meta?.page,
    pocket: meta?.pocket,
    locationLabel: meta?.locationLabel,
  };
}

export function setOwned(setId: string, copyId: string, slotKey: string, owned: boolean, meta?: ActivityCardMeta) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  const sc = setCollectionOf(state, setId);
  const already = !!sc.owned[copyId]?.[slotKey];
  if (owned === already) return;

  update((s) => {
    const cur = setCollectionOf(s, setId);
    const copy = { ...(cur.owned[copyId] ?? {}) };
    // New cards start as Near Mint; change it any time in the card's details.
    if (owned) copy[slotKey] = copy[slotKey] ?? { c: DEFAULT_CONDITION };
    else delete copy[slotKey];
    const copyName = cur.copies.find((c) => c.id === copyId)?.name;
    const entry = cardActivityEntry(owned ? 'added' : 'removed', setId, copyId, copyName, slotKey, meta);
    return {
      ...s,
      sets: { ...s.sets, [setId]: { ...cur, owned: { ...cur.owned, [copyId]: copy }, updatedAt: Date.now() } },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}

/** Marks (or clears) many cards in one or more copies at once — e.g. a whole binder page. Keeps conditions already set. */
export function setOwnedMany(
  setId: string,
  copyIds: string[],
  slotKeys: string[],
  owned: boolean,
  metaByKey?: Record<string, ActivityCardMeta>,
) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const cur = setCollectionOf(s, setId);
    const next = { ...cur.owned };
    const events: ActivityEntry[] = [];
    for (const cid of copyIds) {
      const copy = { ...(next[cid] ?? {}) };
      for (const k of slotKeys) {
        const already = !!copy[k];
        if (owned === already) continue;
        if (owned) copy[k] = copy[k] ?? { c: DEFAULT_CONDITION };
        else delete copy[k];
        const copyName = cur.copies.find((c) => c.id === cid)?.name;
        events.push(cardActivityEntry(owned ? 'added' : 'removed', setId, cid, copyName, k, metaByKey?.[k]));
      }
      next[cid] = copy;
    }
    let activity = s.activity ?? [];
    for (const entry of events) activity = reduceActivity(activity, { type: 'append', entry });
    return {
      ...s,
      sets: { ...s.sets, [setId]: { ...cur, owned: next, updatedAt: Date.now() } },
      activity,
    };
  });
}

export function toggleOwned(setId: string, copyId: string, slotKey: string, meta?: ActivityCardMeta) {
  setOwned(setId, copyId, slotKey, !isOwned(setCollectionOf(state, setId), copyId, slotKey), meta);
}

export function setCondition(setId: string, copyId: string, slotKey: string, c: Condition | undefined, meta?: ActivityCardMeta) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const cur = setCollectionOf(s, setId);
    const prev = cur.owned[copyId]?.[slotKey]?.c ?? DEFAULT_CONDITION;
    const next = c ?? DEFAULT_CONDITION;
    if (prev === next && cur.owned[copyId]?.[slotKey]) {
      return s;
    }
    const copy = { ...(cur.owned[copyId] ?? {}) };
    copy[slotKey] = { ...(copy[slotKey] ?? {}), c: next };
    const id = uid();
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind: 'condition_set',
      setId,
      setName: meta?.setName ?? setId,
      slotKey,
      cardName: meta?.cardName,
      localId: meta?.localId,
      variantLabel: meta?.variantLabel,
      rarity: meta?.rarity,
      price: meta?.price,
      copyId,
      copyName: cur.copies.find((x) => x.id === copyId)?.name,
      note: prev === next ? `Condition ${next}` : `Condition ${prev} → ${next}`,
    };
    return {
      ...s,
      sets: { ...s.sets, [setId]: { ...cur, owned: { ...cur.owned, [copyId]: copy }, updatedAt: Date.now() } },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}

export function setExtras(setId: string, slotKey: string, n: number, meta?: ActivityCardMeta) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const cur = setCollectionOf(s, setId);
    const prev = cur.extras[slotKey] ?? 0;
    const v = Math.max(0, Math.min(999, Math.round(n || 0)));
    if (v === prev) return s;
    const extras = { ...cur.extras };
    if (v) extras[slotKey] = v;
    else delete extras[slotKey];
    const id = uid();
    const kind = prev === 0 ? 'extras_added' : v === 0 ? 'extras_removed' : 'extras_updated';
    const note =
      prev === 0 ? `Extras set to ${v}` : v === 0 ? `Removed extras (was ${prev})` : `Extras ${prev} → ${v}`;
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind,
      setId,
      setName: meta?.setName ?? setId,
      slotKey,
      cardName: meta?.cardName,
      localId: meta?.localId,
      variantLabel: meta?.variantLabel,
      rarity: meta?.rarity,
      price: meta?.price,
      note,
    };
    return {
      ...s,
      sets: { ...s.sets, [setId]: { ...cur, extras, updatedAt: Date.now() } },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}

/** Moves one spare card into a copy that's missing it. */
export function applyExtraToCopy(setId: string, slotKey: string, copyId: string, meta?: ActivityCardMeta) {
  const sc = setCollectionOf(state, setId);
  if (!(sc.extras[slotKey] > 0) || isOwned(sc, copyId, slotKey)) return;
  setExtras(setId, slotKey, sc.extras[slotKey] - 1, meta);
  setOwned(setId, copyId, slotKey, true, meta);
}

// ---------- Expenses ----------

export function addExpense(e: Omit<Expense, 'id'>) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const row = { ...e, id: uid() };
    const id = uid();
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind: 'expense_added',
      setId: row.setId ?? '',
      setName: row.setId ?? 'General',
      expenseId: row.id,
      price: row.amount,
      note: row.note ? `${row.date} · ${row.note}` : row.date,
    };
    return { ...s, expenses: [...s.expenses, row], activity: reduceActivity(s.activity ?? [], { type: 'append', entry }) };
  });
}
export function updateExpense(id: string, patch: Partial<Omit<Expense, 'id'>>) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const prev = s.expenses.find((e) => e.id === id);
    if (!prev) return s;
    const row = { ...prev, ...patch };
    const eid = uid();
    const entry: ActivityEntry = {
      id: eid,
      groupId: eid,
      at: Date.now(),
      kind: 'expense_updated',
      setId: row.setId ?? '',
      setName: row.setId ?? 'General',
      expenseId: row.id,
      price: row.amount,
      note: row.note ? `${row.date} · ${row.note}` : row.date,
    };
    return {
      ...s,
      expenses: s.expenses.map((e) => (e.id === id ? row : e)),
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}
export function deleteExpense(id: string) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  // Remember the deletion so a sync from another device can't bring it back.
  update((s) => {
    const prev = s.expenses.find((e) => e.id === id);
    const eid = uid();
    const entry: ActivityEntry | null = prev
      ? {
          id: eid,
          groupId: eid,
          at: Date.now(),
          kind: 'expense_removed',
          setId: prev.setId ?? '',
          setName: prev.setId ?? 'General',
          expenseId: prev.id,
          price: prev.amount,
          note: prev.note ? `Removed · ${prev.note}` : 'Removed expense',
        }
      : null;
    return {
      ...s,
      expenses: s.expenses.filter((e) => e.id !== id),
      deletedExpenseIds: [...(s.deletedExpenseIds ?? []), id],
      activity: entry ? reduceActivity(s.activity ?? [], { type: 'append', entry }) : s.activity,
    };
  });
}

// ---------- Value history ----------

/** Records a value snapshot. Several refreshes on the same day keep only the latest. */
export function addSnapshot(snap: Snapshot) {
  if (readOnly) return; // automatic upkeep — nothing to save on a view-only collection
  update((s) => {
    const day = new Date(snap.at).toDateString();
    const rest = s.snapshots.filter((x) => !(x.setId === snap.setId && new Date(x.at).toDateString() === day));
    return { ...s, snapshots: [...rest, snap].sort((a, b) => a.at - b.at) };
  });
}

// ---------- Settings & bulk ----------

/** Display preferences; on a view-only collection they change your view without saving to it. */
function updateSettings(patch: Partial<CollectionState['settings']>) {
  if (readOnly) {
    state = { ...state, settings: { ...state.settings, ...patch } };
    emit();
    return;
  }
  update((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
}

export function setLayout(layout: Layout) {
  updateSettings({ layout });
}

export function setBinderOrder(order: BinderOrder) {
  updateSettings({ order });
}

/** Per-set binder shell color (#rrggbb), or null to restore the default look. */
export function setBinderColor(setId: string, color: string | null) {
  updateSet(setId, (sc) => {
    if (!color) {
      const { binderColor: _drop, ...rest } = sc;
      return rest;
    }
    return { ...sc, binderColor: color };
  });
}

export function replaceCollection(next: CollectionState, meta?: { note?: string }) {
  update(() => {
    const filled = applyActivityBackfill(next);
    const id = uid();
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind: 'backup_merged',
      setId: '',
      setName: 'Collection',
      note: meta?.note ?? 'Imported or replaced collection from backup',
    };
    return {
      ...filled,
      activity: reduceActivity(filled.activity ?? [], { type: 'append', entry }),
    };
  });
  return flush();
}

/** Sets you've started: any card marked, or any sealed product owned. */
export function startedSetIds(s: CollectionState): string[] {
  return Object.entries(s.sets)
    .filter(([, sc]) => Object.values(sc.owned).some((m) => Object.keys(m).length > 0) || hasSealed(sc))
    .map(([id]) => id);
}

// ---------- Cards you add to a binder (promos from other sets, hand-entered cards) ----------

export function addCardsToSet(setId: string, slots: Slot[]) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  if (!slots.length) return;
  update((s) => {
    const sc = setCollectionOf(s, setId);
    const keys = new Set(slots.map((x) => x.key));
    const next = { ...sc, added: [...(sc.added ?? []).filter((x) => !keys.has(x.key)), ...slots], updatedAt: Date.now() };
    const id = uid();
    const names = [...new Set(slots.map((x) => x.name))].slice(0, 3).join(', ');
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind: 'cards_added',
      setId,
      setName: setId,
      cardName: names || undefined,
      note: `Added ${slots.length} slot${slots.length === 1 ? '' : 's'} to binder`,
    };
    return {
      ...s,
      sets: { ...s.sets, [setId]: next },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}

/** Removes every variant of an added card, and its owned marks / extras. */
export function removeAddedCard(setId: string, cardId: string) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const sc = setCollectionOf(s, setId);
    const goneSlots = (sc.added ?? []).filter((x) => x.cardId === cardId);
    if (!goneSlots.length) return s;
    const gone = new Set(goneSlots.map((x) => x.key));
    const owned = Object.fromEntries(
      Object.entries(sc.owned).map(([cid, m]) => [cid, Object.fromEntries(Object.entries(m).filter(([k]) => !gone.has(k)))]),
    );
    const extras = Object.fromEntries(Object.entries(sc.extras).filter(([k]) => !gone.has(k)));
    const id = uid();
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind: 'cards_removed',
      setId,
      setName: setId,
      cardName: goneSlots[0]?.name,
      note: `Removed added card${goneSlots[0]?.name ? ` · ${goneSlots[0].name}` : ''}`,
    };
    return {
      ...s,
      sets: {
        ...s.sets,
        [setId]: { ...sc, added: (sc.added ?? []).filter((x) => x.cardId !== cardId), owned, extras, updatedAt: Date.now() },
      },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}

/** Refreshed details/prices for added cards (same keys are replaced in place). */
export function updateAddedSlots(setId: string, fresh: Slot[]) {
  if (readOnly) return; // automatic upkeep — nothing to save on a view-only collection
  if (!fresh.length) return;
  updateSet(setId, (sc) => {
    const byKey = new Map(fresh.map((s) => [s.key, s]));
    const freshCards = new Set(fresh.map((s) => s.cardId));
    const kept = (sc.added ?? []).filter((s) => !freshCards.has(s.cardId) || byKey.has(s.key));
    const merged = kept.map((s) => byKey.get(s.key) ?? s);
    for (const f of fresh) if (!merged.some((m) => m.key === f.key)) merged.push(f);
    return { ...sc, added: merged };
  });
}

/**
 * When card data improves (e.g. a set-wide stamp is no longer treated as a separate printing), move your
 * marks from old slot keys onto the matching new ones so nothing you entered is lost.
 */
export function migrateSlotKeys(setId: string, validKeys: Set<string>, setWideStamps: string[] = []) {
  if (readOnly) return; // automatic upkeep — nothing to save on a view-only collection
  const sc = state.sets[setId];
  if (!sc) return;
  // A promo placeholder ("pending") that has since become a real card moves to that card's first printing.
  const firstKeyOfCard = new Map<string, string>();
  for (const k of validKeys) {
    const c = k.split('|')[0];
    if (!firstKeyOfCard.has(c)) firstKeyOfCard.set(c, k);
  }
  const fix = (key: string) => {
    if (validKeys.has(key)) return key;
    const [card, variant] = key.split('|');
    if (RENAMED_CARDS[card]) return firstKeyOfCard.get(RENAMED_CARDS[card]) ?? key;
    if (variant === 'pending') return firstKeyOfCard.get(card) ?? key;
    const stripped = `${card}|${variant.split('.').filter((p) => !setWideStamps.includes(p)).join('.')}`;
    return validKeys.has(stripped) ? stripped : key;
  };
  let changed = false;
  const owned = Object.fromEntries(
    Object.entries(sc.owned).map(([cid, m]) => [
      cid,
      Object.fromEntries(
        Object.entries(m).map(([k, v]) => {
          const nk = fix(k);
          if (nk !== k) changed = true;
          return [nk, v];
        }),
      ),
    ]),
  );
  const extras: Record<string, number> = {};
  for (const [k, v] of Object.entries(sc.extras)) {
    const nk = fix(k);
    if (nk !== k) changed = true;
    extras[nk] = (extras[nk] ?? 0) + v;
  }
  if (changed) updateSet(setId, (cur) => ({ ...cur, owned, extras }));
  // When a set's layout follows a published guide and that layout changes, put its sections back in the
  // guide's order once (you can rearrange them again afterwards).
  const rev = GUIDE_LAYOUT_REV[setId];
  if (rev && (state.sets[setId]?.guideRev ?? 0) < rev) {
    updateSet(setId, (cur) => {
      const { groupOrder: _drop, ...rest } = cur;
      return { ...rest, guideRev: rev };
    });
  }
}

/** Your order for the groups at the back of a set's binder. */
export function setGroupOrder(setId: string, order: string[]) {
  updateSet(setId, (sc) => ({ ...sc, groupOrder: order }));
}

// ---------- Sealed products ----------

function logSealed(
  s: CollectionState,
  opts: {
    setId: string;
    setName?: string;
    sealedId: string;
    sealedName: string;
    prev: number;
    next: number;
  },
): CollectionState {
  if (opts.prev === opts.next) return s;
  const id = uid();
  const kind = opts.prev <= 0 && opts.next > 0 ? 'sealed_added' : opts.next <= 0 ? 'sealed_removed' : 'sealed_updated';
  const entry: ActivityEntry = {
    id,
    groupId: id,
    at: Date.now(),
    kind,
    setId: opts.setId,
    setName: opts.setName ?? opts.setId,
    sealedId: opts.sealedId,
    sealedName: opts.sealedName,
    sealedPrevQty: opts.prev,
    sealedQty: opts.next,
    note:
      kind === 'sealed_updated'
        ? `Qty ${opts.prev} → ${opts.next}`
        : kind === 'sealed_added'
          ? `Qty ${opts.next}`
          : `Removed (was ${opts.prev})`,
  };
  return { ...s, activity: reduceActivity(s.activity ?? [], { type: 'append', entry }) };
}

export function setSealedQty(setId: string, productId: string, qty: number, meta?: { name?: string; setName?: string }) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const cur = setCollectionOf(s, setId);
    const sealed = { ...(cur.sealed ?? {}) };
    const prev = sealed[productId] ?? 0;
    const q = Math.max(0, Math.min(9999, Math.round(qty || 0)));
    if (q) sealed[productId] = q;
    else delete sealed[productId];
    const nextState: CollectionState = {
      ...s,
      sets: { ...s.sets, [setId]: { ...cur, sealed, updatedAt: Date.now() } },
    };
    return logSealed(nextState, {
      setId,
      setName: meta?.setName,
      sealedId: productId,
      sealedName: meta?.name ?? `Product ${productId}`,
      prev,
      next: q,
    });
  });
}

export function addCustomSealed(setId: string, item: Omit<CustomSealed, 'id'>, meta?: { setName?: string }) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  const newId = `cs-${uid()}`;
  update((s) => {
    const cur = setCollectionOf(s, setId);
    const nextState: CollectionState = {
      ...s,
      sets: {
        ...s.sets,
        [setId]: { ...cur, sealedCustom: [...(cur.sealedCustom ?? []), { ...item, id: newId }], updatedAt: Date.now() },
      },
    };
    return logSealed(nextState, {
      setId,
      setName: meta?.setName,
      sealedId: newId,
      sealedName: item.name,
      prev: 0,
      next: item.qty,
    });
  });
}

export function updateCustomSealed(setId: string, id: string, patch: Partial<Omit<CustomSealed, 'id'>>, meta?: { setName?: string }) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const cur = setCollectionOf(s, setId);
    const prevItem = (cur.sealedCustom ?? []).find((x) => x.id === id);
    if (!prevItem) return s;
    const nextItem = { ...prevItem, ...patch };
    const nextState: CollectionState = {
      ...s,
      sets: {
        ...s.sets,
        [setId]: {
          ...cur,
          sealedCustom: (cur.sealedCustom ?? []).map((x) => (x.id === id ? nextItem : x)),
          updatedAt: Date.now(),
        },
      },
    };
    if (patch.qty != null && patch.qty !== prevItem.qty) {
      return logSealed(nextState, {
        setId,
        setName: meta?.setName,
        sealedId: id,
        sealedName: nextItem.name,
        prev: prevItem.qty,
        next: nextItem.qty,
      });
    }
    return nextState;
  });
}

export function removeCustomSealed(setId: string, id: string, meta?: { setName?: string }) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const cur = setCollectionOf(s, setId);
    const prevItem = (cur.sealedCustom ?? []).find((x) => x.id === id);
    if (!prevItem) return s;
    const nextState: CollectionState = {
      ...s,
      sets: {
        ...s.sets,
        [setId]: { ...cur, sealedCustom: (cur.sealedCustom ?? []).filter((x) => x.id !== id), updatedAt: Date.now() },
      },
    };
    return logSealed(nextState, {
      setId,
      setName: meta?.setName,
      sealedId: id,
      sealedName: prevItem.name,
      prev: prevItem.qty,
      next: 0,
    });
  });
}

export function hasSealed(sc: SetCollection) {
  return Object.values(sc.sealed ?? {}).some((q) => q > 0) || (sc.sealedCustom ?? []).some((x) => x.qty > 0);
}

// ---------- Your own prices ----------

/** Set (or clear with null) your own price for a card; it's used instead of the market price. */
export function setMyPrice(setId: string, slotKey: string, price: number | null, meta?: ActivityCardMeta) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const cur = setCollectionOf(s, setId);
    const myPrices = { ...(cur.myPrices ?? {}) };
    const prev = myPrices[slotKey];
    const clearing = price == null || !Number.isFinite(price) || price < 0;
    if (clearing) delete myPrices[slotKey];
    else myPrices[slotKey] = Math.round(price * 100) / 100;
    const next = clearing ? undefined : myPrices[slotKey];
    if (prev === next) {
      return { ...s, sets: { ...s.sets, [setId]: { ...cur, myPrices, updatedAt: Date.now() } } };
    }
    const id = uid();
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind: clearing ? 'price_cleared' : 'price_set',
      setId,
      setName: meta?.setName ?? setId,
      slotKey,
      cardName: meta?.cardName,
      localId: meta?.localId,
      variantLabel: meta?.variantLabel,
      rarity: meta?.rarity,
      price: next ?? null,
      prevPrice: clearing ? undefined : prev,
      note: clearing ? (prev != null ? `Cleared (was $${prev})` : 'Cleared') : `Set to $${next}`,
    };
    return {
      ...s,
      sets: { ...s.sets, [setId]: { ...cur, myPrices, updatedAt: Date.now() } },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}

/** Include or leave out a back-of-binder group (subset, promo list, energies…). Your marks in it are kept. */
export function setGroupVisible(setId: string, groupId: string, shown: boolean) {
  updateSet(setId, (sc) => ({ ...sc, groupVisibility: { ...(sc.groupVisibility ?? {}), [groupId]: shown } }));
}

// ---------- Shopping list purchase & activity ----------

export type PurchaseCardInfo = {
  setId: string;
  setName: string;
  slotKey: string;
  cardName: string;
  localId: string;
  variantLabel: string;
  rarity?: string;
  price?: number | null;
  page?: number;
  pocket?: number;
  locationLabel?: string;
  /** When the shopping list is filtered to specific copies, prefer those names first. */
  preferCopyNames?: string[];
  /** Optional note stored on the purchase row (for example a scan condition note). */
  note?: string;
};

/**
 * Mark the slot owned in the first copy that still needs it, and log a pending
 * "to place in binder" activity. Returns null when every copy already owns it
 * (caller should tell the user and optionally dismissShoppingSlot).
 *
 * Does not also log a separate `added` event — the purchase is the source of truth.
 */
export function purchaseFirstAvailable(info: PurchaseCardInfo): { groupId: string; copy: CopyInfo; entry: ActivityEntry } | null {
  if (readOnly) {
    readOnlyNotice?.();
    return null;
  }
  const sc = setCollectionOf(state, info.setId);
  const target = firstAvailableCopy(sc, info.slotKey, info.preferCopyNames);
  if (!target.ok) return null;

  const groupId = uid();
  const entry: ActivityEntry = {
    ...info,
    id: uid(),
    groupId,
    at: Date.now(),
    kind: 'purchase',
    copyId: target.copy.id,
    copyName: target.copy.name,
  };

  update((s) => {
    const cur = setCollectionOf(s, info.setId);
    const copyOwned = { ...(cur.owned[target.copy.id] ?? {}) };
    copyOwned[info.slotKey] = copyOwned[info.slotKey] ?? { c: DEFAULT_CONDITION };
    const dismissed = { ...(cur.shoppingDismissed ?? {}) };
    delete dismissed[info.slotKey];
    return {
      ...s,
      sets: {
        ...s.sets,
        [info.setId]: {
          ...cur,
          owned: { ...cur.owned, [target.copy.id]: copyOwned },
          shoppingDismissed: Object.keys(dismissed).length ? dismissed : undefined,
          updatedAt: Date.now(),
        },
      },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });

  return { groupId, copy: target.copy, entry };
}

/** Undo a purchase: clear ownership for that copy/slot and append an `undone` activity event. */
export function undoPurchase(groupId: string): boolean {
  if (readOnly) {
    readOnlyNotice?.();
    return false;
  }
  const latest = latestByGroup(state.activity ?? []).get(groupId);
  if (!latest || !latest.slotKey || !latest.copyId) return false;
  if (latest.kind !== 'purchase' && latest.kind !== 'unplaced') return false;

  update((s) => {
    const cur = setCollectionOf(s, latest.setId);
    const copyOwned = { ...(cur.owned[latest.copyId!] ?? {}) };
    delete copyOwned[latest.slotKey!];
    return {
      ...s,
      sets: {
        ...s.sets,
        [latest.setId]: {
          ...cur,
          owned: { ...cur.owned, [latest.copyId!]: copyOwned },
          updatedAt: Date.now(),
        },
      },
      activity: reduceActivity(s.activity ?? [], { type: 'undone', groupId, at: Date.now(), id: uid() }),
    };
  });
  return true;
}

export function markActivityPlaced(groupId: string): boolean {
  if (readOnly) {
    readOnlyNotice?.();
    return false;
  }
  // Compare the list itself: at the size cap, a successful change can leave the length the same.
  const log = state.activity ?? [];
  if (reduceActivity(log, { type: 'placed', groupId, at: Date.now(), id: 'probe' }) === log) return false;
  update((s) => ({ ...s, activity: reduceActivity(s.activity ?? [], { type: 'placed', groupId, at: Date.now(), id: uid() }) }));
  return true;
}

export function undoMarkPlaced(groupId: string): boolean {
  if (readOnly) {
    readOnlyNotice?.();
    return false;
  }
  // Compare the list itself: at the size cap, a successful change can leave the length the same.
  const log = state.activity ?? [];
  if (reduceActivity(log, { type: 'unplaced', groupId, at: Date.now(), id: 'probe' }) === log) return false;
  update((s) => ({ ...s, activity: reduceActivity(s.activity ?? [], { type: 'unplaced', groupId, at: Date.now(), id: uid() }) }));
  return true;
}

/** Hide a slot from the shopping list without changing ownership (all-copies-owned dismiss). */
export function dismissShoppingSlot(setId: string, slotKey: string, meta?: ActivityCardMeta) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const sc = setCollectionOf(s, setId);
    if (sc.shoppingDismissed?.[slotKey]) return s;
    const id = uid();
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind: 'shopping_dismissed',
      setId,
      setName: meta?.setName ?? setId,
      slotKey,
      cardName: meta?.cardName,
      localId: meta?.localId,
      variantLabel: meta?.variantLabel,
      rarity: meta?.rarity,
      price: meta?.price,
      note: 'Hidden from shopping list',
    };
    return {
      ...s,
      sets: {
        ...s.sets,
        [setId]: {
          ...sc,
          shoppingDismissed: { ...(sc.shoppingDismissed ?? {}), [slotKey]: true },
          updatedAt: Date.now(),
        },
      },
      activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
    };
  });
}

/** Log a physical-card photo change (photo itself stays on-device). */
export function logPhotoActivity(
  kind: Extract<ActivityKind, 'photo_saved' | 'photo_removed'>,
  info: { setId: string; slotKey: string; setName?: string; cardName?: string; localId?: string; variantLabel?: string },
) {
  if (readOnly) {
    readOnlyNotice?.();
    return;
  }
  update((s) => {
    const id = uid();
    const entry: ActivityEntry = {
      id,
      groupId: id,
      at: Date.now(),
      kind,
      setId: info.setId,
      setName: info.setName ?? info.setId,
      slotKey: info.slotKey,
      cardName: info.cardName,
      localId: info.localId,
      variantLabel: info.variantLabel,
      note: kind === 'photo_saved' ? 'Photo saved on this device' : 'Photo removed from this device',
    };
    return { ...s, activity: reduceActivity(s.activity ?? [], { type: 'append', entry }) };
  });
}

// ---------- Bulk (spares that are not filling a binder copy) ----------

function commitBulk(change: BulkChange): BulkEntry | null {
  if (change.noop) return change.entry;
  const id = uid();
  const entry: ActivityEntry = {
    id,
    groupId: id,
    at: change.entry.updatedAt,
    kind: change.kind,
    setId: change.entry.setId,
    setName: change.entry.setName,
    slotKey: change.entry.slotKey,
    cardName: change.entry.cardName,
    localId: change.entry.localId,
    variantLabel: change.entry.variantLabel,
    rarity: change.entry.rarity,
    price: change.entry.price,
    note: change.note,
  };
  update((s) => ({
    ...s,
    bulk: change.lists.bulk.length ? change.lists.bulk : undefined,
    deletedBulkIds: change.lists.deletedBulkIds.length ? change.lists.deletedBulkIds : undefined,
    activity: reduceActivity(s.activity ?? [], { type: 'append', entry }),
  }));
  return change.entry;
}

/** Add a spare card, or increase the quantity if this printing is already in bulk. */
export function addToBulk(draft: BulkDraft): BulkEntry | null {
  if (readOnly) {
    readOnlyNotice?.();
    return null;
  }
  return commitBulk(addBulk(emptyBulkLists(state.bulk, state.deletedBulkIds), draft, uid(), Date.now()));
}

export function changeBulkQty(id: string, qty: number): BulkEntry | null {
  if (readOnly) {
    readOnlyNotice?.();
    return null;
  }
  const change = setBulkQuantity(emptyBulkLists(state.bulk, state.deletedBulkIds), id, qty, Date.now());
  if (!change) return null;
  return commitBulk(change);
}

export function changeBulkNote(id: string, note: string): BulkEntry | null {
  if (readOnly) {
    readOnlyNotice?.();
    return null;
  }
  const change = setBulkNote(emptyBulkLists(state.bulk, state.deletedBulkIds), id, note, Date.now());
  if (!change) return null;
  return commitBulk(change);
}

export function removeFromBulk(id: string): boolean {
  if (readOnly) {
    readOnlyNotice?.();
    return false;
  }
  const change = removeBulk(emptyBulkLists(state.bulk, state.deletedBulkIds), id, Date.now());
  if (!change) return false;
  commitBulk(change);
  return true;
}
