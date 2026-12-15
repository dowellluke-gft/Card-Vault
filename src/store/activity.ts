// Activity / reminder log: purchases, binder adds/removes, sealed changes, price edits.
// Append-only events. Pending "to place" status is derived from the latest event per purchase groupId.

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
  | 'extras_removed';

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
  /** Short human note (e.g. price change). */
  note?: string;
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
 * Cap log size for sync payloads. Always keep the latest event for every still-pending
 * purchase group, then fill the rest with the newest remaining entries.
 */
export function trimActivity(log: ActivityEntry[], max = MAX_ACTIVITY_ENTRIES): ActivityEntry[] {
  if (log.length <= max) return log;
  const pendingIds = new Set(pendingPlacements(log).map((e) => e.groupId));
  const keep = new Set<string>();
  // Keep every event in still-pending groups (small), then newest overall.
  for (const e of log) {
    if (pendingIds.has(e.groupId)) keep.add(e.id);
  }
  for (let i = log.length - 1; i >= 0 && keep.size < max; i--) keep.add(log[i].id);
  return log.filter((e) => keep.has(e.id));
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
  }
}

/** Activity kinds offered in the Activity tab filter. */
export const ACTIVITY_FILTER_KINDS: { value: ActivityKind | 'pending'; label: string }[] = [
  { value: 'purchase', label: 'Purchased' },
  { value: 'added', label: 'Added to binder' },
  { value: 'removed', label: 'Removed' },
  { value: 'placed', label: 'Placed' },
  { value: 'unplaced', label: 'Unplaced' },
  { value: 'undone', label: 'Purchase undone' },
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
  { value: 'pending', label: 'Pending to place' },
];
