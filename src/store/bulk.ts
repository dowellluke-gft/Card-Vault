// Spare cards that are not filling a binder copy.
// Rows live on the collection document (so they sync with everything else).
// Photos do not — see src/lib/scan/photos.ts.
import type { BulkEntry } from './types';

export interface BulkDraft {
  setId: string;
  setName: string;
  slotKey: string;
  cardId: string;
  cardName: string;
  localId: string;
  variantLabel: string;
  rarity?: string;
  image?: string;
  price?: number | null;
  qty?: number;
  conditionNote?: string;
}

export interface BulkLists {
  bulk: BulkEntry[];
  deletedBulkIds: string[];
}

export interface BulkChange {
  lists: BulkLists;
  entry: BulkEntry;
  kind: 'bulk_added' | 'bulk_updated' | 'bulk_removed';
  note: string;
  noop?: boolean;
}

export function emptyBulkLists(bulk?: BulkEntry[], deletedBulkIds?: string[]): BulkLists {
  return { bulk: bulk ?? [], deletedBulkIds: deletedBulkIds ?? [] };
}

export function addBulk(lists: BulkLists, draft: BulkDraft, id: string, at: number): BulkChange {
  const qty = clampQty(draft.qty ?? 1, 1);
  const noteText = cleanNote(draft.conditionNote);
  const existing = lists.bulk.find((e) => e.setId === draft.setId && e.slotKey === draft.slotKey);
  if (existing) {
    const entry: BulkEntry = {
      ...existing,
      qty: clampQty(existing.qty + qty, 1),
      updatedAt: at,
      conditionNote: noteText ?? existing.conditionNote,
      image: draft.image ?? existing.image,
      price: draft.price !== undefined ? draft.price : existing.price,
    };
    return {
      lists: { ...lists, bulk: lists.bulk.map((e) => (e.id === existing.id ? entry : e)) },
      entry,
      kind: 'bulk_updated',
      note: `Bulk quantity ${existing.qty} → ${entry.qty}`,
    };
  }
  const entry: BulkEntry = {
    id,
    setId: draft.setId,
    setName: draft.setName,
    slotKey: draft.slotKey,
    cardId: draft.cardId,
    cardName: draft.cardName,
    localId: draft.localId,
    variantLabel: draft.variantLabel,
    rarity: draft.rarity,
    image: draft.image,
    price: draft.price,
    qty,
    addedAt: at,
    updatedAt: at,
    conditionNote: noteText,
  };
  return {
    lists: { ...lists, bulk: [entry, ...lists.bulk] },
    entry,
    kind: 'bulk_added',
    note: entry.conditionNote ? `Added to bulk · ${entry.conditionNote}` : 'Added to bulk',
  };
}

export function setBulkQuantity(lists: BulkLists, id: string, qty: number, at: number): BulkChange | null {
  const current = lists.bulk.find((e) => e.id === id);
  if (!current) return null;
  const nextQty = clampQty(qty, 0);
  if (nextQty === current.qty) return { lists, entry: current, kind: 'bulk_updated', note: '', noop: true };
  if (nextQty === 0) return removeBulk(lists, id, at);
  const entry = { ...current, qty: nextQty, updatedAt: at };
  return {
    lists: { ...lists, bulk: lists.bulk.map((e) => (e.id === id ? entry : e)) },
    entry,
    kind: 'bulk_updated',
    note: `Bulk quantity ${current.qty} → ${nextQty}`,
  };
}

export function setBulkNote(lists: BulkLists, id: string, note: string, at: number): BulkChange | null {
  const current = lists.bulk.find((e) => e.id === id);
  if (!current) return null;
  const conditionNote = cleanNote(note);
  if (conditionNote === current.conditionNote) return { lists, entry: current, kind: 'bulk_updated', note: '', noop: true };
  const entry = { ...current, conditionNote, updatedAt: at };
  return {
    lists: { ...lists, bulk: lists.bulk.map((e) => (e.id === id ? entry : e)) },
    entry,
    kind: 'bulk_updated',
    note: conditionNote ? `Bulk note: ${conditionNote}` : 'Cleared bulk note',
  };
}

export function removeBulk(lists: BulkLists, id: string, at: number): BulkChange | null {
  const current = lists.bulk.find((e) => e.id === id);
  if (!current) return null;
  const deleted = lists.deletedBulkIds.includes(id) ? lists.deletedBulkIds : [...lists.deletedBulkIds, id].slice(-500);
  return {
    lists: { bulk: lists.bulk.filter((e) => e.id !== id), deletedBulkIds: deleted },
    entry: { ...current, updatedAt: at, qty: 0 },
    kind: 'bulk_removed',
    note: `Removed from bulk (was ${current.qty})`,
  };
}

/**
 * Combine bulk rows from two devices. The same id keeps the newer edit.
 * Two offline adds of the same printing (different ids) add their quantities together,
 * and the extra id is remembered as deleted so it does not come back.
 */
export function mergeBulkLists(
  local: BulkEntry[] | undefined,
  remote: BulkEntry[] | undefined,
  localDeleted: string[] | undefined,
  remoteDeleted: string[] | undefined,
): { bulk?: BulkEntry[]; deletedBulkIds?: string[] } {
  const deleted = new Set([...(localDeleted ?? []), ...(remoteDeleted ?? [])]);
  const byId = new Map<string, BulkEntry>();
  for (const entry of [...(remote ?? []), ...(local ?? [])]) {
    if (!entry?.id || deleted.has(entry.id)) continue;
    const current = byId.get(entry.id);
    if (!current || (entry.updatedAt ?? 0) >= (current.updatedAt ?? 0)) byId.set(entry.id, entry);
  }
  const bySlot = new Map<string, BulkEntry[]>();
  for (const entry of byId.values()) {
    const key = `${entry.setId}|${entry.slotKey}`;
    const group = bySlot.get(key) ?? [];
    group.push(entry);
    bySlot.set(key, group);
  }
  const bulk: BulkEntry[] = [];
  for (const group of bySlot.values()) {
    group.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    const keep = { ...group[0] };
    if (group.length > 1) {
      keep.qty = clampQty(group.reduce((sum, entry) => sum + (entry.qty || 0), 0), 1);
      for (const extra of group.slice(1)) deleted.add(extra.id);
    }
    bulk.push(keep);
  }
  bulk.sort((a, b) => b.addedAt - a.addedAt);
  const deletedBulkIds = [...deleted].slice(-500);
  return {
    bulk: bulk.length ? bulk : undefined,
    deletedBulkIds: deletedBulkIds.length ? deletedBulkIds : undefined,
  };
}

export function normalizeBulk(raw: unknown): BulkEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: BulkEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Partial<BulkEntry>;
    if (typeof entry.id !== 'string' || typeof entry.setId !== 'string' || typeof entry.slotKey !== 'string') continue;
    if (typeof entry.cardName !== 'string' || typeof entry.qty !== 'number') continue;
    const qty = clampQty(entry.qty, 0);
    if (!qty) continue;
    out.push({
      id: entry.id,
      setId: entry.setId,
      setName: typeof entry.setName === 'string' ? entry.setName : entry.setId,
      slotKey: entry.slotKey,
      cardId: typeof entry.cardId === 'string' ? entry.cardId : entry.slotKey,
      cardName: entry.cardName,
      localId: typeof entry.localId === 'string' ? entry.localId : '',
      variantLabel: typeof entry.variantLabel === 'string' ? entry.variantLabel : 'Normal',
      rarity: typeof entry.rarity === 'string' ? entry.rarity : undefined,
      image: typeof entry.image === 'string' ? entry.image : undefined,
      price: typeof entry.price === 'number' ? entry.price : entry.price === null ? null : undefined,
      qty,
      addedAt: typeof entry.addedAt === 'number' ? entry.addedAt : Date.now(),
      updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now(),
      conditionNote: cleanNote(typeof entry.conditionNote === 'string' ? entry.conditionNote : undefined),
    });
  }
  return out;
}

function clampQty(qty: number, min: number) {
  if (!Number.isFinite(qty)) return min;
  return Math.max(min, Math.min(999, Math.round(qty)));
}

function cleanNote(note: string | undefined) {
  const text = note?.trim().slice(0, 120);
  return text ? text : undefined;
}
