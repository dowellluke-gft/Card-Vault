// How reconstructed ("backfilled") rows share the activity log with real ones. Real entries always win:
// backfilled rows only use space real entries leave free, and never describe something a real entry covers.
import type { ActivityEntry, ActivityKind } from './activity';

/** Used when no trustworthy timestamp exists (sorts oldest; never shown as a date). */
export const BEFORE_TRACKING_AT = 0;

type Family = 'own' | 'extra' | 'bulk' | 'sealed' | 'price' | 'expense';

const FAMILY: Partial<Record<ActivityKind, Family>> = {
  added: 'own',
  removed: 'own',
  purchase: 'own',
  placed: 'own',
  unplaced: 'own',
  undone: 'own',
  extras_added: 'extra',
  extras_updated: 'extra',
  extras_removed: 'extra',
  bulk_added: 'bulk',
  bulk_updated: 'bulk',
  bulk_removed: 'bulk',
  sealed_added: 'sealed',
  sealed_updated: 'sealed',
  sealed_removed: 'sealed',
  price_set: 'price',
  price_cleared: 'price',
  expense_added: 'expense',
  expense_updated: 'expense',
  expense_removed: 'expense',
};

const SUMMARY: Record<Family, { kind: ActivityKind; title: (n: number) => string }> = {
  own: { kind: 'added', title: (n) => `${plural(n, 'card')} owned` },
  extra: { kind: 'extras_added', title: (n) => `${plural(n, 'card')} with extras` },
  bulk: { kind: 'bulk_added', title: (n) => `${plural(n, 'card')} in bulk` },
  sealed: { kind: 'sealed_added', title: (n) => `${plural(n, 'sealed product')} owned` },
  price: { kind: 'price_set', title: (n) => `${plural(n, 'custom price')} set` },
  expense: { kind: 'expense_added', title: (n) => `${plural(n, 'expense')} recorded` },
};

const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

const itemOf = (family: Family, e: ActivityEntry) =>
  family === 'sealed' ? e.sealedId : family === 'expense' ? e.expenseId : e.slotKey;

function keyFor(family: Family, e: ActivityEntry, item: string) {
  // An expense can move to another set, so its id alone identifies it.
  if (family === 'expense') return `expense|${item}`;
  return `${family}|${e.setId}|${family === 'own' ? (e.copyId ?? '') : ''}|${item}`;
}

/** Identifies what an entry is about (e.g. this card in this copy). Summary rows cover several things. */
export function trackedKeys(e: ActivityEntry): string[] {
  const family = FAMILY[e.kind];
  if (!family) return [];
  if (Array.isArray(e.summaryKeys)) return e.summaryKeys.map((k) => keyFor(family, e, k));
  const item = itemOf(family, e);
  return item ? [keyFor(family, e, item)] : [];
}

/** True for entries that say the thing came into the collection at that moment, so it wasn't there before. */
function startsFromNothing(e: ActivityEntry) {
  if (e.kind === 'price_set') return e.prevPrice == null;
  return ['added', 'purchase', 'placed', 'unplaced', 'extras_added', 'bulk_added', 'sealed_added', 'expense_added'].includes(e.kind);
}

/**
 * Things whose history is fully in the real log: the first thing it says about them is that they arrived.
 * A card first seen being *removed* is not included; it really was owned before tracking began.
 */
function fullyLogged(real: ActivityEntry[]): Set<string> {
  const first = new Map<string, ActivityEntry>();
  for (const e of real) {
    for (const k of trackedKeys(e)) {
      const cur = first.get(k);
      if (!cur || e.at < cur.at) first.set(k, e);
    }
  }
  return new Set([...first].filter(([, e]) => startsFromNothing(e)).map(([k]) => k));
}

const bucketId = (family: Family, e: ActivityEntry) =>
  family === 'expense' ? 'bf:sum:expense' : `bf:sum:${family}:${e.setId}:${family === 'own' ? (e.copyId ?? '') : ''}`;

function summaryRow(family: Family, from: ActivityEntry, keys: Iterable<string>): ActivityEntry {
  const summaryKeys = [...new Set(keys)].sort();
  const id = bucketId(family, from);
  return {
    id,
    groupId: id,
    at: BEFORE_TRACKING_AT,
    kind: SUMMARY[family].kind,
    setId: family === 'expense' ? '' : from.setId,
    setName: family === 'expense' ? 'General' : from.setName,
    copyId: family === 'own' ? from.copyId : undefined,
    copyName: family === 'own' ? from.copyName : undefined,
    cardName: `${SUMMARY[family].title(summaryKeys.length)} before tracking began`,
    note: 'Summary · too many to list one by one',
    summaryKeys,
    backfilled: true,
    undated: true,
  };
}

/** Folds rows into one summary per set and copy. A bucket that already has a summary absorbs its single rows. */
function fold(rows: ActivityEntry[], shouldFold: (family: Family) => boolean): ActivityEntry[] {
  const buckets = new Map<string, { family: Family; from: ActivityEntry; keys: string[]; summarize: boolean; rows: Map<string, ActivityEntry> }>();
  for (const e of rows) {
    const family = FAMILY[e.kind];
    if (!family) continue;
    const id = bucketId(family, e);
    let b = buckets.get(id);
    if (!b) buckets.set(id, (b = { family, from: e, keys: [], summarize: shouldFold(family), rows: new Map() }));
    if (Array.isArray(e.summaryKeys)) {
      b.summarize = true;
      b.keys.push(...e.summaryKeys);
    } else {
      const item = itemOf(family, e);
      if (item) b.keys.push(item);
      if (!b.rows.has(e.id)) b.rows.set(e.id, e);
    }
  }
  return [...buckets.values()].flatMap((b) => (b.summarize ? [summaryRow(b.family, b.from, b.keys)] : [...b.rows.values()]));
}

/** Fits backfilled rows into `room` entries: one per card if possible, then summaries, then the largest summaries. */
export function fitBackfill(rows: ActivityEntry[], room: number): ActivityEntry[] {
  if (room <= 0 || !rows.length) return [];
  let out = fold(rows, () => false);
  if (out.length > room) out = fold(out, (f) => f === 'own');
  if (out.length > room) out = fold(out, () => true);
  if (out.length > room) {
    const rank = (e: ActivityEntry) => (e.kind === 'added' ? 0 : 1);
    out = out
      .sort((a, b) => rank(a) - rank(b) || (b.summaryKeys?.length ?? 0) - (a.summaryKeys?.length ?? 0) || a.id.localeCompare(b.id))
      .slice(0, room);
  }
  return out;
}

/** Removes backfilled rows (or parts of summaries) that the real log turns out to cover. */
export function dropCovered(rows: ActivityEntry[], real: ActivityEntry[]): ActivityEntry[] {
  if (!rows.length) return rows;
  const covered = fullyLogged(real);
  return rows.flatMap((e) => {
    const family = FAMILY[e.kind];
    if (!family) return [];
    if (!Array.isArray(e.summaryKeys)) return trackedKeys(e).some((k) => covered.has(k)) ? [] : [e];
    const keys = e.summaryKeys.filter((k) => !covered.has(keyFor(family, e, k)));
    return keys.length ? [summaryRow(family, e, keys)] : [];
  });
}
