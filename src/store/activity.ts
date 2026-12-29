// Activity / reminder log: purchases, binder adds/removes, sealed changes, price edits.
// Append-only events. Pending "to place" status is derived from the latest event per purchase groupId.

import { dropCovered, fitBackfill } from './backfillRows';

export const MAX_ACTIVITY_ENTRIES = 1500;

export type ActivityKind =
  | 'purchase'
  | 'placed'
  | 'unplaced'
  | 'undone'
  | 'added'
  | 'removed'
  | 'sealed_added'
  | 'sealed_updated'
  | 'sealed_removed'
  | 'price_set'
  | 'price_cleared'
  | 'bulk_added'
  | 'bulk_updated'
  | 'bulk_removed'
  | 'extras_added'
  | 'extras_updated'
  | 'extras_removed'
  | 'condition_set'
  | 'expense_added'
  | 'expense_updated'
  | 'expense_removed'
  | 'shopping_dismissed'
  | 'cards_added'
  | 'cards_removed'
  | 'copy_added'
  | 'copy_removed'
  | 'photo_saved'
  | 'photo_removed'
  | 'backup_merged';

export interface ActivityEntry {
  id: string;
  /** Ties purchase → placed / unplaced / undone. For other events, usually equals `id`. */
  groupId: string;
  at: number;
  kind: ActivityKind;
  setId: string;
  setName: string;
  /** Card / pocket fields (absent on sealed-only events). */
  slotKey?: string;
  cardName?: string;
  localId?: string;
  variantLabel?: string;
  rarity?: string;
  price?: number | null;
  copyId?: string;
  copyName?: string;
  page?: number;
  pocket?: number;
  locationLabel?: string;
  /** Sealed product fields. */
  sealedId?: string;
  sealedName?: string;
  sealedQty?: number;
  sealedPrevQty?: number;
  /** Which expense an expense_* event is about. */
  expenseId?: string;
  /** On price_set: your earlier price, when it replaced one. */
  prevPrice?: number;
  /** Short human note (e.g. price change). */
  note?: string;
  /** Reconstructed from existing data (inception backfill). */
  backfilled?: boolean;
  /** No trustworthy timestamp — UI shows "Before tracking began". */
  undated?: boolean;
  /**
   * Backfilled summary of many items in one set and copy: the slot keys / ids it stands for. Kept so
   * two devices' summaries combine exactly and items the real log covers can be taken out.
   */
  summaryKeys?: string[];
}

/** Coarse groups for the Activity filter (OR within a group). */
export const ACTIVITY_KIND_GROUPS: { value: string; label: string; kinds: ActivityKind[] }[] = [
  { value: 'binder', label: 'Binder', kinds: ['added', 'removed', 'condition_set', 'cards_added', 'cards_removed', 'copy_added', 'copy_removed'] },
  { value: 'purchases', label: 'Purchases', kinds: ['purchase', 'placed', 'unplaced', 'undone'] },
  {
    value: 'spares',
    label: 'Bulk / extras',
    kinds: ['bulk_added', 'bulk_updated', 'bulk_removed', 'extras_added', 'extras_updated', 'extras_removed'],
  },
  { value: 'sealed', label: 'Sealed', kinds: ['sealed_added', 'sealed_updated', 'sealed_removed'] },
  { value: 'prices', label: 'Prices', kinds: ['price_set', 'price_cleared'] },
  { value: 'expenses', label: 'Expenses', kinds: ['expense_added', 'expense_updated', 'expense_removed'] },
  { value: 'photos', label: 'Photos', kinds: ['photo_saved', 'photo_removed'] },
  { value: 'other', label: 'Other', kinds: ['shopping_dismissed', 'backup_merged'] },
];

export function activityGroupOf(kind: ActivityKind): string {
  for (const g of ACTIVITY_KIND_GROUPS) if (g.kinds.includes(kind)) return g.value;
  return 'other';
}

/** Optional card details supplied by UI when logging ownership changes. */
export interface ActivityCardMeta {
  setName?: string;
  cardName?: string;
  localId?: string;
  variantLabel?: string;
  rarity?: string;
  price?: number | null;
  page?: number;
  pocket?: number;
  locationLabel?: string;
}

export type ActivityAction =
  | { type: 'append'; entry: ActivityEntry }
  | { type: 'placed'; groupId: string; at: number; id: string }
  | { type: 'unplaced'; groupId: string; at: number; id: string }
  | { type: 'undone'; groupId: string; at: number; id: string };

/** Latest event for each groupId (by `at`). */
export function latestByGroup(log: ActivityEntry[]): Map<string, ActivityEntry> {
  const map = new Map<string, ActivityEntry>();
  for (const e of log) {
    const cur = map.get(e.groupId);
    if (!cur || e.at >= cur.at) map.set(e.groupId, e);
  }
  return map;
}

/** Purchases still waiting to be put in the physical binder. */
export function pendingPlacements(log: ActivityEntry[]): ActivityEntry[] {
  const out: ActivityEntry[] = [];
  for (const e of latestByGroup(log).values()) {
    if (e.kind === 'purchase' || e.kind === 'unplaced') out.push(e);
  }
  out.sort((a, b) => b.at - a.at);
  return out;
}

export function pendingCount(log: ActivityEntry[]): number {
  return pendingPlacements(log).length;
}

/** Activity for one pocket (any copy), newest first. */
export function activityForSlot(log: ActivityEntry[], setId: string, slotKey: string): ActivityEntry[] {
  return log.filter((e) => e.setId === setId && e.slotKey === slotKey).slice().sort((a, b) => b.at - a.at);
}

function cloneCardFields(base: ActivityEntry, patch: { id: string; at: number; kind: ActivityKind; groupId: string }): ActivityEntry {
  return { ...base, id: patch.id, at: patch.at, kind: patch.kind, groupId: patch.groupId };
}

/** Pure reducer for purchase-chain transitions and generic appends (unit-tested). */
export function reduceActivity(log: ActivityEntry[], action: ActivityAction): ActivityEntry[] {
  if (action.type === 'append') return trimActivity([...log, action.entry]);

  const latest = latestByGroup(log).get(action.groupId);
  if (!latest) return log;

  if (action.type === 'placed') {
    if (latest.kind !== 'purchase' && latest.kind !== 'unplaced') return log;
    return trimActivity([...log, cloneCardFields(latest, { id: action.id, at: action.at, kind: 'placed', groupId: action.groupId })]);
  }

  if (action.type === 'unplaced') {
    if (latest.kind !== 'placed') return log;
    return trimActivity([...log, cloneCardFields(latest, { id: action.id, at: action.at, kind: 'unplaced', groupId: action.groupId })]);
  }

  // undone — cancel a purchase that is still pending
  if (latest.kind !== 'purchase' && latest.kind !== 'unplaced') return log;
  return trimActivity([...log, cloneCardFields(latest, { id: action.id, at: action.at, kind: 'undone', groupId: action.groupId })]);
}

/**
 * Cap log size for sync payloads. Backfilled rows give way first (they shrink to summaries, then go), so
 * they never cost a real entry. Among real entries, always keep the latest event for every still-pending
 * purchase group, then fill the rest with the newest remaining entries.
 */
export function trimActivity(log: ActivityEntry[], max = MAX_ACTIVITY_ENTRIES): ActivityEntry[] {
  if (log.length <= max) return log;
  const real = log.filter((e) => !e.backfilled);
  if (real.length < log.length) {
    const kept = trimActivity(real, max);
    return [...fitBackfill(log.filter((e) => e.backfilled), max - kept.length), ...kept];
  }
  const pendingIds = new Set(pendingPlacements(log).map((e) => e.groupId));
  const keep = new Set<string>();
  // Keep every event in still-pending groups (small), then newest overall.
  for (const e of log) {
    if (pendingIds.has(e.groupId)) keep.add(e.id);
  }
  for (let i = log.length - 1; i >= 0 && keep.size < max; i--) keep.add(log[i].id);
  return log.filter((e) => keep.has(e.id));
}

/**
 * Combine two copies of the log. Real entries are joined by id; `maxReal` caps only those. Backfilled rows
 * are then reduced to what the combined real log doesn't cover and what still fits. They go first in the
 * list because app versions without backfill drop from the front when they trim.
 */
export function mergeActivityLogs(base: ActivityEntry[], over: ActivityEntry[], maxReal = Infinity): ActivityEntry[] {
  const byId = new Map<string, ActivityEntry>();
  const backfilled: ActivityEntry[] = [];
  for (const e of [...base, ...over]) {
    if (!e?.id) continue;
    if (e.backfilled) backfilled.push(e);
    else byId.set(e.id, e);
  }
  const real = [...byId.values()].sort((a, b) => a.at - b.at);
  const kept = real.length > maxReal ? real.slice(-maxReal) : real;
  return [...fitBackfill(dropCovered(backfilled, real), MAX_ACTIVITY_ENTRIES - kept.length), ...kept];
}

export function activityKindLabel(kind: ActivityKind): string {
  switch (kind) {
    case 'purchase':
      return 'Purchased';
    case 'placed':
      return 'Placed in binder';
    case 'unplaced':
      return 'Marked unplaced';
    case 'undone':
      return 'Purchase undone';
    case 'added':
      return 'Added to binder';
    case 'removed':
      return 'Removed from binder';
    case 'sealed_added':
      return 'Sealed added';
    case 'sealed_updated':
      return 'Sealed updated';
    case 'sealed_removed':
      return 'Sealed removed';
    case 'price_set':
      return 'Price set';
    case 'price_cleared':
      return 'Price cleared';
    case 'bulk_added':
      return 'Added to bulk';
    case 'bulk_updated':
      return 'Bulk updated';
    case 'bulk_removed':
      return 'Removed from bulk';
    case 'extras_added':
      return 'Extras added';
    case 'extras_updated':
      return 'Extras updated';
    case 'extras_removed':
      return 'Extras removed';
    case 'condition_set':
      return 'Condition set';
    case 'expense_added':
      return 'Expense added';
    case 'expense_updated':
      return 'Expense updated';
    case 'expense_removed':
      return 'Expense removed';
    case 'shopping_dismissed':
      return 'Hidden from shopping';
    case 'cards_added':
      return 'Cards added to set';
    case 'cards_removed':
      return 'Added card removed';
    case 'copy_added':
      return 'Copy added';
    case 'copy_removed':
      return 'Copy removed';
    case 'photo_saved':
      return 'Photo saved';
    case 'photo_removed':
      return 'Photo removed';
    case 'backup_merged':
      return 'Backup imported';
  }
}

/** When an event happened, for display. Undated history never shows a made-up date. */
export function activityWhen(e: ActivityEntry): { iso?: string; label: string } {
  if (e.undated || e.at <= 0) return { label: 'Before tracking began' };
  const d = new Date(e.at);
  return { iso: d.toISOString(), label: d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) };
}

/** Activity kinds offered in the Activity tab filter. */
export const ACTIVITY_FILTER_KINDS: { value: ActivityKind | 'pending'; label: string }[] = [
  { value: 'purchase', label: 'Purchased' },
  { value: 'added', label: 'Added to binder' },
  { value: 'removed', label: 'Removed' },
  { value: 'placed', label: 'Placed' },
  { value: 'unplaced', label: 'Unplaced' },
  { value: 'undone', label: 'Purchase undone' },
  { value: 'condition_set', label: 'Condition set' },
  { value: 'sealed_added', label: 'Sealed added' },
  { value: 'sealed_updated', label: 'Sealed updated' },
  { value: 'sealed_removed', label: 'Sealed removed' },
  { value: 'price_set', label: 'Price set' },
  { value: 'price_cleared', label: 'Price cleared' },
  { value: 'bulk_added', label: 'Added to bulk' },
  { value: 'bulk_updated', label: 'Bulk updated' },
  { value: 'bulk_removed', label: 'Removed from bulk' },
  { value: 'extras_added', label: 'Extras added' },
  { value: 'extras_updated', label: 'Extras updated' },
  { value: 'extras_removed', label: 'Extras removed' },
  { value: 'expense_added', label: 'Expense added' },
  { value: 'expense_updated', label: 'Expense updated' },
  { value: 'expense_removed', label: 'Expense removed' },
  { value: 'shopping_dismissed', label: 'Hidden from shopping' },
  { value: 'cards_added', label: 'Cards added to set' },
  { value: 'cards_removed', label: 'Added card removed' },
  { value: 'copy_added', label: 'Copy added' },
  { value: 'copy_removed', label: 'Copy removed' },
  { value: 'photo_saved', label: 'Photo saved' },
  { value: 'photo_removed', label: 'Photo removed' },
  { value: 'backup_merged', label: 'Backup imported' },
  { value: 'pending', label: 'Pending to place' },
];
