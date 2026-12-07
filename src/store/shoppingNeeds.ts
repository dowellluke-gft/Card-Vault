/**
 * Shopping-list need lines: derived from missing owned slots (exact slot key = card + printing).
 * Owning one variant never clears another printing of the same number/name.
 */
import type { Slot } from '../data/types';
import { filterCopiesNeeding } from '../lib/listFilters';
import type { SetCollection } from './types';
import { copiesNeeding } from './stats';

export interface ShoppingNeedLine {
  slot: Slot;
  qty: number;
  /** Copy names that still need this exact slot key. */
  copies: string[];
}

/**
 * Build shopping need lines for one set's binder slots.
 * A line appears only when at least one (filtered) copy still lacks that exact variant key.
 */
export function shoppingNeedLines(
  sc: SetCollection,
  slots: readonly Slot[],
  opts?: {
    copyNames?: readonly string[];
    availableCopyNames?: readonly string[];
    isDismissed?: (slotKey: string) => boolean;
  },
): ShoppingNeedLine[] {
  const out: ShoppingNeedLine[] = [];
  for (const slot of slots) {
    if (opts?.isDismissed?.(slot.key)) continue;
    const need = filterCopiesNeeding(
      copiesNeeding(sc, slot),
      opts?.copyNames ?? [],
      opts?.availableCopyNames,
    );
    if (!need.length) continue;
    out.push({ slot, qty: need.length, copies: need.map((c) => c.name) });
  }
  return out;
}

/**
 * True when every binder copy already owns this exact slot key
 * (so the card must not appear on an unfiltered shopping list).
 */
export function everyCopyOwnsSlot(sc: SetCollection, slotKey: string): boolean {
  return sc.copies.length > 0 && sc.copies.every((c) => !!sc.owned[c.id]?.[slotKey]);
}

/** Cards whose every required copy is already owned — must never appear in shoppingNeedLines. */
export function fullyOwnedFalsePositives(
  sc: SetCollection,
  slots: readonly Slot[],
  opts?: { copyNames?: readonly string[]; availableCopyNames?: readonly string[] },
): Slot[] {
  const lines = shoppingNeedLines(sc, slots, opts);
  return lines.map((l) => l.slot).filter((slot) => everyCopyOwnsSlot(sc, slot.key));
}

/** Card column title: number + name (variant lives in the prominent subtitle). */
export function shoppingCardTitle(slot: Pick<Slot, 'localId' | 'name'>): string {
  return `#${slot.localId} ${slot.name}`;
}

/**
 * Card column subtitle parts: variant first (needed printing), then rarity.
 * Callers render variant with a stronger style so same-name rows stay distinct.
 */
export function shoppingCardSubtitle(slot: Pick<Slot, 'variantLabel' | 'rarity'>): {
  variant: string;
  rarity: string;
} {
  return { variant: slot.variantLabel, rarity: slot.rarity };
}

/**
 * Short “needed in …” label for the copies that still lack this printing.
 * Always returns text when any copies are listed so qty=1 multi-copy gaps stay visible.
 */
export function shoppingNeedCopiesLabel(copies: readonly string[]): string | null {
  if (!copies.length) return null;
  if (copies.length === 1) return `Needed in ${copies[0]}`;
  if (copies.length <= 3) return `Needed in ${copies.join(', ')}`;
  return `Needed in ${copies.length} copies`;
}
