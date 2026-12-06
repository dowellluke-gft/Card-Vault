// First-come-first-serve purchase: put a bought card into the first binder copy that still needs it.
import type { CopyInfo, SetCollection } from './types';

export type PurchaseTarget =
  | { ok: true; copy: CopyInfo; index: number }
  | { ok: false; reason: 'all-owned' };

/**
 * First-come-first-serve across copies: walk `sc.copies` in order (Copy 1, Copy 2, …)
 * and return the first that does not yet own `slotKey`.
 *
 * Ownership is keyed by slot key (card + variant / pocket), so reverse holos and other
 * printings are independent pockets — same as the binder and shopping list.
 */
export function firstAvailableCopy(sc: SetCollection, slotKey: string): PurchaseTarget {
  for (let i = 0; i < sc.copies.length; i++) {
    const copy = sc.copies[i];
    if (!sc.owned[copy.id]?.[slotKey]) return { ok: true, copy, index: i };
  }
  return { ok: false, reason: 'all-owned' };
}

/** Slot keys dismissed from the shopping list without owning (or after an all-owned race). */
export function isShoppingDismissed(sc: SetCollection, slotKey: string): boolean {
  return !!sc.shoppingDismissed?.[slotKey];
}
