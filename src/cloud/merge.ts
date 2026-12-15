// Combines two versions of the same collection (e.g. two devices saved at nearly the same moment).
// Each set keeps whichever side changed it most recently, so editing different sets never clashes.
import type { ActivityEntry } from '../store/activity';
import { mergeBulkLists } from '../store/bulk';
import type { CollectionState, Expense, Snapshot } from '../store/types';

export function mergeForSync(local: CollectionState, remote: CollectionState): CollectionState {
  const sets: CollectionState['sets'] = { ...remote.sets };
  for (const [id, sc] of Object.entries(local.sets)) {
    const r = remote.sets[id];
    if (!r || (sc.updatedAt ?? 0) > (r.updatedAt ?? 0)) sets[id] = sc;
  }

  const deleted = new Set([...(local.deletedExpenseIds ?? []), ...(remote.deletedExpenseIds ?? [])]);
  const expenses = new Map<string, Expense>();
  // remote first, then local edits on top (an edit changes amount/date/note of the same id)
  for (const e of [...remote.expenses, ...local.expenses]) if (!deleted.has(e.id)) expenses.set(e.id, e);

  const snapKey = (s: Snapshot) => `${s.setId}|${new Date(s.at).toDateString()}`;
  const snaps = new Map<string, Snapshot>();
  for (const s of [...remote.snapshots, ...local.snapshots]) {
    const k = snapKey(s);
    const cur = snaps.get(k);
    if (!cur || s.at > cur.at) snaps.set(k, s);
  }

  // Activity is append-only by event id (purchase / placed / unplaced / undone).
  const activity = new Map<string, ActivityEntry>();
  for (const e of [...(remote.activity ?? []), ...(local.activity ?? [])]) {
    if (e?.id) activity.set(e.id, e);
  }

  const newer = (local.updatedAt ?? 0) >= (remote.updatedAt ?? 0) ? local : remote;
  const bulk = mergeBulkLists(local.bulk, remote.bulk, local.deletedBulkIds, remote.deletedBulkIds);
  const backfillAts = [local.activityBackfilledAt, remote.activityBackfilledAt].filter(
    (n): n is number => typeof n === 'number',
  );
  return {
    schema: 1,
    sets,
    expenses: [...expenses.values()],
    snapshots: [...snaps.values()].sort((a, b) => a.at - b.at),
    settings: newer.settings,
    deletedExpenseIds: deleted.size ? [...deleted].slice(-500) : undefined,
    activity: [...activity.values()].sort((a, b) => a.at - b.at).slice(-2000),
    bulk: bulk.bulk,
    deletedBulkIds: bulk.deletedBulkIds,
    activityBackfilledAt: backfillAts.length ? Math.max(...backfillAts) : undefined,
    updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0),
  };
}

/** True when a collection has nothing in it worth keeping. */
export function isEmptyCollection(s: CollectionState) {
  return (
    !s.expenses.length &&
    !(s.bulk?.length) &&
    Object.values(s.sets).every(
      (sc) =>
        !Object.values(sc.owned).some((m) => Object.keys(m).length) &&
        !Object.keys(sc.extras).length &&
        !Object.values(sc.sealed ?? {}).some(Boolean) &&
        !(sc.sealedCustom ?? []).length &&
        !(sc.added ?? []).length,
    )
  );
}
