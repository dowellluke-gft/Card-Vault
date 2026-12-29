/**
 * Reconstructs activity from existing collection data, once.
 * Ids are deterministic (`bf:…`) and anything already in the log is skipped, so running it again
 * (another device, or an older app version that dropped the flag) adds nothing new.
 */
import { RENAMED_CARDS } from '../data/setPromos';
import { MAX_ACTIVITY_ENTRIES, type ActivityEntry } from './activity';
import { BEFORE_TRACKING_AT, dropCovered, fitBackfill, trackedKeys } from './backfillRows';
import type { CollectionState } from './types';

function expenseAt(date: string): number | null {
  // Local noon, so time zones don't shift the day shown in the list.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!m) return null;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0).getTime();
  return Number.isFinite(t) ? t : null;
}

type Row = Omit<ActivityEntry, 'groupId' | 'at' | 'backfilled' | 'undated'>;

function row(partial: Row, at: number | null = null): ActivityEntry {
  const dated = at != null && at > 0;
  return { ...partial, groupId: partial.id, at: dated ? at : BEFORE_TRACKING_AT, undated: dated ? undefined : true, backfilled: true };
}

/** One row for every card, extra, bulk entry, sealed product, custom price and expense in the collection. */
function rowsFromCollection(state: CollectionState): ActivityEntry[] {
  const out: ActivityEntry[] = [];
  for (const [setId, sc] of Object.entries(state.sets)) {
    // The real set name is filled in when the list is shown (see lib/activityNames.ts).
    const set = { setId, setName: setId };
    for (const copy of sc.copies) {
      for (const slotKey of Object.keys(sc.owned[copy.id] ?? {})) {
        out.push(
          row({
            ...set,
            id: `bf:owned:${setId}:${copy.id}:${slotKey}`,
            kind: 'added',
            slotKey,
            copyId: copy.id,
            copyName: copy.name,
            note: 'Reconstructed from owned cards',
          }),
        );
      }
    }
    for (const [slotKey, qty] of Object.entries(sc.extras ?? {})) {
      if (!qty) continue;
      out.push(
        row({ ...set, id: `bf:extra:${setId}:${slotKey}`, kind: 'extras_added', slotKey, note: `${qty} extra${qty === 1 ? '' : 's'} · reconstructed` }),
      );
    }
    const sealed = [
      ...Object.entries(sc.sealed ?? {}).map(([id, qty]) => ({ id, qty, name: `Product ${id}` })),
      ...(sc.sealedCustom ?? []),
    ];
    for (const item of sealed) {
      if (!item.qty) continue;
      out.push(
        row({
          ...set,
          id: `bf:sealed:${setId}:${item.id}`,
          kind: 'sealed_added',
          sealedId: item.id,
          sealedName: item.name,
          sealedQty: item.qty,
          sealedPrevQty: 0,
          note: `Qty ${item.qty} · reconstructed`,
        }),
      );
    }
    for (const [slotKey, price] of Object.entries(sc.myPrices ?? {})) {
      out.push(row({ ...set, id: `bf:price:${setId}:${slotKey}`, kind: 'price_set', slotKey, price, note: `$${price} · reconstructed` }));
    }
  }

  for (const b of state.bulk ?? []) {
    out.push(
      row(
        {
          id: `bf:bulk:${b.id}`,
          kind: 'bulk_added',
          setId: b.setId,
          setName: b.setName,
          slotKey: b.slotKey,
          cardName: b.cardName,
          localId: b.localId,
          variantLabel: b.variantLabel,
          rarity: b.rarity,
          price: b.price,
          note: `Qty ${b.qty} · reconstructed${b.conditionNote ? ` · ${b.conditionNote}` : ''}`,
        },
        b.addedAt,
      ),
    );
  }

  for (const e of state.expenses) {
    const at = expenseAt(e.date);
    out.push(
      row(
        {
          id: `bf:expense:${e.id}`,
          kind: 'expense_added',
          setId: e.setId ?? '',
          setName: e.setId ?? 'General',
          expenseId: e.id,
          price: e.amount,
          cardName: e.note?.trim() || 'Expense',
          note: at == null ? 'Reconstructed' : `${e.date} · reconstructed`,
        },
        at,
      ),
    );
  }
  return out;
}

/** Mirrors `migrateSlotKeys`: true when marks under `from` would have been moved to `to`. */
function slotKeyMoved(from: string, to: string) {
  const [fromCard, fromVariant = ''] = from.split('|');
  const [toCard, toVariant = ''] = to.split('|');
  if (RENAMED_CARDS[fromCard] === toCard) return true;
  if (fromCard !== toCard) return false;
  if (fromVariant === 'pending') return true;
  const had = fromVariant.split('.');
  const has = toVariant.split('.');
  return had.length > has.length && has.every((p) => had.includes(p));
}

/** Rows the log has no entry for yet, including entries logged under a slot key that has since been renamed. */
function missingFromLog(state: CollectionState): ActivityEntry[] {
  const log = state.activity ?? [];
  const last = new Map<string, ActivityEntry>();
  for (const e of log) {
    for (const k of trackedKeys(e)) {
      const cur = last.get(k);
      if (!cur || e.at >= cur.at) last.set(k, e);
    }
  }
  const rows = rowsFromCollection(state);
  const current = new Set(rows.flatMap(trackedKeys));
  const split = (k: string) => {
    const i = k.indexOf('|', k.indexOf('|', k.indexOf('|') + 1) + 1);
    return [k.slice(0, i), k.slice(i + 1)] as const;
  };
  const orphans = new Map<string, string[]>();
  for (const [k, e] of last) {
    if (current.has(k) || !/^(own|extra)\|/.test(k) || ['removed', 'undone', 'extras_removed'].includes(e.kind)) continue;
    const [scope, slotKey] = split(k);
    orphans.set(scope, [...(orphans.get(scope) ?? []), slotKey]);
  }
  return rows.filter((r) => {
    const [k] = trackedKeys(r);
    if (last.has(k)) return false;
    const [scope, slotKey] = split(k);
    return !orphans.get(scope)?.some((old) => slotKeyMoved(old, slotKey));
  });
}

/** Adds the missing history to a collection. Real entries are kept exactly as they are. */
export function applyActivityBackfill(state: CollectionState, now = Date.now()): CollectionState {
  if (state.activityBackfilledAt) return state;
  const log = state.activity ?? [];
  const real = log.filter((e) => !e.backfilled);
  const existing = log.filter((e) => e.backfilled);
  const rows = dropCovered([...existing, ...missingFromLog(state)], real);
  return {
    ...state,
    activity: [...fitBackfill(rows, MAX_ACTIVITY_ENTRIES - real.length), ...real],
    activityBackfilledAt: now,
  };
}

/** Done only if both sides were done; otherwise the backfill runs again and fills in whichever side was missing. */
export function mergeBackfilledAt(a: CollectionState, b: CollectionState): number | undefined {
  return a.activityBackfilledAt && b.activityBackfilledAt ? Math.max(a.activityBackfilledAt, b.activityBackfilledAt) : undefined;
}
