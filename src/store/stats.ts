// All the numbers: completion, value owned, cost to complete — for one copy or all copies.
import type { SetData, Slot } from '../data/types';
import type { Expense, SetCollection } from './types';
import { binderSlots } from './binderSlots';

export const ALL = 'all';
/** Spare cards for this set: binder extras + scanned bulk (not a binder copy). */
export const BULK = 'bulk';
export type CopyView = string; // a copy id, ALL, or BULK

/**
 * View used whenever a binder is opened.
 * Multi-copy → All copies; single-copy → that copy. Never reads storage.
 */
export function defaultCopyView(sc: Pick<SetCollection, 'copies'>): CopyView {
  return sc.copies.length > 1 ? ALL : sc.copies[0]?.id ?? 'c1';
}

/**
 * Keep a mid-visit selection if that copy (or All / Bulk) still makes sense; otherwise fall back.
 * Callers must initialize with defaultCopyView on open — do not feed a stored pick here to "restore" UI.
 */
export function resolveCopyView(viewRaw: CopyView, sc: Pick<SetCollection, 'copies'>): CopyView {
  if (viewRaw === BULK) return BULK;
  if (viewRaw === ALL) return sc.copies.length > 1 ? ALL : sc.copies[0]?.id ?? 'c1';
  if (sc.copies.some((c) => c.id === viewRaw)) return viewRaw;
  return defaultCopyView(sc);
}

/** Compact label for a copy chip on a pocket (e.g. "Copy 2" → "2", long names truncated). */
export function shortCopyLabel(name: string, index: number): string {
  const trimmed = name.trim();
  if (!trimmed) return String(index + 1);
  const numbered = /^copy\s+(\d+)$/i.exec(trimmed);
  if (numbered) return numbered[1];
  return trimmed.length <= 6 ? trimmed : `${trimmed.slice(0, 5)}…`;
}

export interface SetStats {
  ownedCount: number;
  totalCount: number;
  pct: number;
  valueOwned: number;
  costToComplete: number;
  completeValue: number;
  /** Slots with no known price (counted as $0). */
  unpriced: number;
  extrasCount: number;
  extrasValue: number;
  perCopy: { id: string; name: string; owned: number; total: number; pct: number }[];
}

export function ownedCountFor(sc: SetCollection, slotKey: string) {
  let n = 0;
  for (const c of sc.copies) if (sc.owned[c.id]?.[slotKey]) n++;
  return n;
}

export function computeStats(data: SetData, sc: SetCollection, view: CopyView): SetStats {
  // Bulk tab uses the same ownership totals as All copies; spare value is layered in the UI.
  const copies = view === ALL || view === BULK ? sc.copies : sc.copies.filter((c) => c.id === view);
  const k = copies.length || 1;
  let ownedCount = 0;
  let valueOwned = 0;
  let costToComplete = 0;
  let completeValue = 0;
  let unpriced = 0;
  let extrasCount = 0;
  let extrasValue = 0;
  const perCopyOwned = new Map(sc.copies.map((c) => [c.id, 0]));
  const slots = binderSlots(data, sc);
  for (const slot of slots) {
    const price = slot.price ?? 0;
    if (slot.price == null) unpriced++;
    let have = 0;
    for (const c of copies) if (sc.owned[c.id]?.[slot.key]) have++;
    for (const c of sc.copies) if (sc.owned[c.id]?.[slot.key]) perCopyOwned.set(c.id, perCopyOwned.get(c.id)! + 1);
    ownedCount += have;
    valueOwned += have * price;
    costToComplete += (k - have) * price;
    completeValue += k * price;
    const ex = sc.extras[slot.key] ?? 0;
    if (ex) {
      extrasCount += ex;
      extrasValue += ex * price;
    }
  }
  const totalCount = slots.length * k;
  // Spare cards are part of what you hold, so they count in the "All copies" value.
  if (view === ALL || view === BULK) valueOwned += extrasValue;
  return {
    ownedCount,
    totalCount,
    pct: totalCount ? ownedCount / totalCount : 0,
    valueOwned,
    costToComplete,
    completeValue,
    unpriced,
    extrasCount,
    extrasValue,
    perCopy: sc.copies.map((c) => {
      const owned = perCopyOwned.get(c.id) ?? 0;
      return { id: c.id, name: c.name, owned, total: slots.length, pct: slots.length ? owned / slots.length : 0 };
    }),
  };
}

export function spentFor(expenses: Expense[], setId: string | null) {
  return expenses.filter((e) => (setId == null ? true : e.setId === setId)).reduce((a, e) => a + e.amount, 0);
}

/** Copies (by id) that still need this slot. */
export function copiesNeeding(sc: SetCollection, slot: Slot) {
  return sc.copies.filter((c) => !sc.owned[c.id]?.[slot.key]);
}

/** Market value of the sealed products you own for a set, and how many items. */
export function sealedStats(sc: SetCollection, products: { id: number; price: number | null }[] | null | undefined) {
  let value = 0;
  let items = 0;
  let unpriced = 0;
  const priceOf = new Map((products ?? []).map((p) => [String(p.id), p.price]));
  for (const [id, qty] of Object.entries(sc.sealed ?? {})) {
    if (!qty) continue;
    items += qty;
    const price = priceOf.get(id);
    if (price == null) unpriced += qty;
    else value += price * qty;
  }
  for (const c of sc.sealedCustom ?? []) {
    if (!c.qty) continue;
    items += c.qty;
    if (c.price == null) unpriced += c.qty;
    else value += c.price * c.qty;
  }
  return { value, items, unpriced };
}
