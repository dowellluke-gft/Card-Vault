/** Pure helpers for the collection list view (sort + ownership filter). */
import { numberSortParts } from '../data/buildSlots';
import type { Slot } from '../data/types';

export type CollectionListShow = 'all' | 'have' | 'missing';
export type CollectionListPriceSort = 'set' | 'cheap' | 'expensive';

/** Display form `#011/165`, or `#TG05` / existing `1/82` when not a plain number. */
export function formatCollectorNumber(localId: string, official?: number): string {
  const id = localId.trim();
  if (!id) return '#—';
  if (id.includes('/')) return id.startsWith('#') ? id : `#${id}`;
  if (/^\d+$/.test(id) && official != null && official > 0) {
    return `#${id}/${String(official).padStart(id.length, '0')}`;
  }
  return id.startsWith('#') ? id : `#${id}`;
}

/** Sort by collector number (default list order). Name is the tie-breaker. */
export function compareSlotsByNumber(a: Slot, b: Slot): number {
  const [ga, sa, na] = numberSortParts(a.localId);
  const [gb, sb, nb] = numberSortParts(b.localId);
  return ga - gb || (sa < sb ? -1 : sa > sb ? 1 : 0) || na - nb || a.name.localeCompare(b.name) || a.variantLabel.localeCompare(b.variantLabel);
}

/**
 * List view order: number ascending by default.
 * When browsing missing cards, optional cheapest / most-expensive first (unknown prices last).
 */
export function sortSlotsForList(slots: readonly Slot[], priceSort: CollectionListPriceSort = 'set'): Slot[] {
  const out = [...slots];
  if (priceSort === 'cheap' || priceSort === 'expensive') {
    const dir = priceSort === 'cheap' ? 1 : -1;
    out.sort((a, b) => {
      if (a.price == null || b.price == null) return a.price == null ? (b.price == null ? 0 : 1) : -1;
      const byPrice = (a.price - b.price) * dir;
      return byPrice || compareSlotsByNumber(a, b);
    });
    return out;
  }
  out.sort(compareSlotsByNumber);
  return out;
}
