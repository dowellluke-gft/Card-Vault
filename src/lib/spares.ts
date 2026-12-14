// Presentational helpers for bulk + binder extras as one "spare" concept.
// Storage stays separate (collection.bulk vs set.extras) — no count-losing merge.
import type { Slot } from '../data/types';
import type { BulkEntry, CollectionState, SetCollection } from '../store/types';

export type SpareSource = 'bulk' | 'extra';

/** One editable spare line for the Bulk tab / global Bulk page. */
export interface SpareLine {
  /** Stable React key. */
  key: string;
  source: SpareSource;
  setId: string;
  setName: string;
  slotKey: string;
  cardName: string;
  localId: string;
  variantLabel: string;
  rarity?: string;
  image?: string;
  price?: number | null;
  qty: number;
  /** Present when source === 'bulk'. */
  bulkId?: string;
  conditionNote?: string;
  addedAt?: number;
}

/** Qty of scanned/bulk rows for one printing in a set. */
export function bulkQtyFor(bulk: BulkEntry[] | undefined, setId: string, slotKey: string): number {
  let n = 0;
  for (const e of bulk ?? []) {
    if (e.setId === setId && e.slotKey === slotKey) n += e.qty;
  }
  return n;
}

/** Map slotKey → bulk qty for one set. */
export function bulkQtyBySlot(bulk: BulkEntry[] | undefined, setId: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of bulk ?? []) {
    if (e.setId !== setId) continue;
    m.set(e.slotKey, (m.get(e.slotKey) ?? 0) + e.qty);
  }
  return m;
}

/** Binder extras + bulk for one slot. */
export function spareQtyFor(
  sc: Pick<SetCollection, 'extras'>,
  bulk: BulkEntry[] | undefined,
  setId: string,
  slotKey: string,
): number {
  return (sc.extras[slotKey] ?? 0) + bulkQtyFor(bulk, setId, slotKey);
}

export interface SpareLineOptions {
  /** Limit to one set (binder Bulk tab). Omit for the global Bulk page. */
  setId?: string;
  /** Slot lookup for extras (and enrichment). Keyed by setId. */
  slotsBySet?: Record<string, Slot[] | undefined>;
  /** Display names for sets when building extras rows. */
  setNameOf?: (setId: string) => string;
}

/**
 * Flat list of spare lines: real bulk rows plus virtual extras rows.
 * Same printing can appear twice (once per source) so each qty stays independently editable.
 */
export function buildSpareLines(collection: CollectionState, opts: SpareLineOptions = {}): SpareLine[] {
  const out: SpareLine[] = [];
  const setNameOf = opts.setNameOf ?? ((id: string) => id);

  for (const entry of collection.bulk ?? []) {
    if (opts.setId && entry.setId !== opts.setId) continue;
    out.push({
      key: `bulk:${entry.id}`,
      source: 'bulk',
      setId: entry.setId,
      setName: entry.setName,
      slotKey: entry.slotKey,
      cardName: entry.cardName,
      localId: entry.localId,
      variantLabel: entry.variantLabel,
      rarity: entry.rarity,
      image: entry.image,
      price: entry.price,
      qty: entry.qty,
      bulkId: entry.id,
      conditionNote: entry.conditionNote,
      addedAt: entry.addedAt,
    });
  }

  for (const [setId, sc] of Object.entries(collection.sets)) {
    if (opts.setId && setId !== opts.setId) continue;
    const slots = opts.slotsBySet?.[setId];
    const byKey = slots ? new Map(slots.map((s) => [s.key, s])) : undefined;
    for (const [slotKey, qty] of Object.entries(sc.extras ?? {})) {
      if (!qty) continue;
      const slot = byKey?.get(slotKey);
      out.push({
        key: `extra:${setId}:${slotKey}`,
        source: 'extra',
        setId,
        setName: setNameOf(setId),
        slotKey,
        cardName: slot?.name ?? slotKey,
        localId: slot?.localId ?? '',
        variantLabel: slot?.variantLabel ?? 'Normal',
        rarity: slot?.rarity,
        image: slot?.image,
        price: slot?.price,
        qty,
      });
    }
  }

  return out;
}

export function spareLineValue(line: SpareLine): number {
  return (line.price ?? 0) * line.qty;
}

export type SpareSort = 'name' | 'set' | 'qty' | 'value' | 'recent';

export function sortSpareLines(lines: SpareLine[], sort: SpareSort): SpareLine[] {
  const out = lines.slice();
  if (sort === 'name') {
    out.sort((a, b) => a.cardName.localeCompare(b.cardName) || a.localId.localeCompare(b.localId) || a.source.localeCompare(b.source));
  } else if (sort === 'set') {
    out.sort((a, b) => a.setName.localeCompare(b.setName) || a.cardName.localeCompare(b.cardName) || a.source.localeCompare(b.source));
  } else if (sort === 'qty') {
    out.sort((a, b) => b.qty - a.qty || a.cardName.localeCompare(b.cardName));
  } else if (sort === 'value') {
    out.sort((a, b) => spareLineValue(b) - spareLineValue(a) || a.cardName.localeCompare(b.cardName));
  } else if (sort === 'recent') {
    out.sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0) || a.cardName.localeCompare(b.cardName));
  }
  return out;
}

export function filterSpareLines(
  lines: SpareLine[],
  opts: { q?: string; sources?: SpareSource[]; setIds?: string[] },
): SpareLine[] {
  const needle = (opts.q ?? '').trim().toLowerCase().replace(/^#/, '');
  const sources = opts.sources?.length ? new Set(opts.sources) : null;
  const setIds = opts.setIds?.length ? new Set(opts.setIds) : null;
  return lines.filter((line) => {
    if (sources && !sources.has(line.source)) return false;
    if (setIds && !setIds.has(line.setId)) return false;
    if (!needle) return true;
    const hay = `${line.cardName} ${line.localId} ${line.setName} ${line.variantLabel} ${line.conditionNote ?? ''} ${line.source}`.toLowerCase();
    const num = line.localId.toLowerCase().replace(/^0+(?=\d)/, '');
    return hay.includes(needle) || num === needle.replace(/^0+(?=\d)/, '');
  });
}
