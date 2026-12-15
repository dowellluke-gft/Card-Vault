/**
 * One-time, idempotent reconstruction of activity from existing collection data.
 * Deterministic ids (`bf:…`) so re-runs and multi-device sync do not duplicate.
 * Undated history uses at=0 + undated:true → UI shows "Before tracking began".
 */
import type { CollectionState } from './types';
import { reduceActivity, type ActivityEntry, type ActivityKind } from './activity';

/** Epoch used when no trustworthy timestamp exists (sorts oldest; not a real date). */
export const BEFORE_TRACKING_AT = 0;

export interface BackfillPreview {
  counts: Partial<Record<ActivityKind, number>>;
  undated: number;
  dated: number;
  entries: ActivityEntry[];
  /** True when nothing new would be added (already backfilled or empty). */
  noop: boolean;
}

function expenseAt(date: string): number | null {
  // YYYY-MM-DD → local noon to avoid TZ day shifts in the list.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!m) return null;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0).getTime();
  return Number.isFinite(t) ? t : null;
}

function entry(
  partial: Omit<ActivityEntry, 'groupId'> & { groupId?: string },
): ActivityEntry {
  return {
    ...partial,
    groupId: partial.groupId ?? partial.id,
    backfilled: true,
  };
}

/** Build candidate backfill rows without mutating state. Skips ids already in the log. */
export function previewActivityBackfill(state: CollectionState): BackfillPreview {
  const existing = new Set((state.activity ?? []).map((e) => e.id));
  const out: ActivityEntry[] = [];

  for (const [setId, sc] of Object.entries(state.sets)) {
    const setName = setId;
    for (const copy of sc.copies) {
      for (const slotKey of Object.keys(sc.owned[copy.id] ?? {})) {
        const id = `bf:owned:${setId}:${copy.id}:${slotKey}`;
        if (existing.has(id)) continue;
        out.push(
          entry({
            id,
            at: BEFORE_TRACKING_AT,
            kind: 'added',
            setId,
            setName,
            slotKey,
            copyId: copy.id,
            copyName: copy.name,
            undated: true,
            note: 'Reconstructed from owned cards',
          }),
        );
      }
    }

    for (const [slotKey, qty] of Object.entries(sc.extras ?? {})) {
      if (!qty) continue;
      const id = `bf:extra:${setId}:${slotKey}`;
      if (existing.has(id)) continue;
      out.push(
        entry({
          id,
          at: BEFORE_TRACKING_AT,
          kind: 'extras_added',
          setId,
          setName,
          slotKey,
          undated: true,
          note: `${qty} extra${qty === 1 ? '' : 's'} · reconstructed`,
        }),
      );
    }

    for (const [productId, qty] of Object.entries(sc.sealed ?? {})) {
      if (!qty) continue;
      const id = `bf:sealed:${setId}:${productId}`;
      if (existing.has(id)) continue;
      out.push(
        entry({
          id,
          at: BEFORE_TRACKING_AT,
          kind: 'sealed_added',
          setId,
          setName,
          sealedId: productId,
          sealedName: `Product ${productId}`,
          sealedQty: qty,
          sealedPrevQty: 0,
          undated: true,
          note: `Qty ${qty} · reconstructed`,
        }),
      );
    }

    for (const item of sc.sealedCustom ?? []) {
      if (!item.qty) continue;
      const id = `bf:sealed:${setId}:${item.id}`;
      if (existing.has(id)) continue;
      out.push(
        entry({
          id,
          at: BEFORE_TRACKING_AT,
          kind: 'sealed_added',
          setId,
          setName,
          sealedId: item.id,
          sealedName: item.name,
          sealedQty: item.qty,
          sealedPrevQty: 0,
          undated: true,
          note: `Qty ${item.qty} · reconstructed`,
        }),
      );
    }

    for (const [slotKey, price] of Object.entries(sc.myPrices ?? {})) {
      const id = `bf:price:${setId}:${slotKey}`;
      if (existing.has(id)) continue;
      out.push(
        entry({
          id,
          at: BEFORE_TRACKING_AT,
          kind: 'price_set',
          setId,
          setName,
          slotKey,
          price,
          undated: true,
          note: `$${price} · reconstructed`,
        }),
      );
    }
  }

  for (const b of state.bulk ?? []) {
    const id = `bf:bulk:${b.id}`;
    if (existing.has(id)) continue;
    out.push(
      entry({
        id,
        at: typeof b.addedAt === 'number' && b.addedAt > 0 ? b.addedAt : BEFORE_TRACKING_AT,
        kind: 'bulk_added',
        setId: b.setId,
        setName: b.setName,
        slotKey: b.slotKey,
        cardName: b.cardName,
        localId: b.localId,
        variantLabel: b.variantLabel,
        rarity: b.rarity,
        price: b.price,
        undated: !(typeof b.addedAt === 'number' && b.addedAt > 0),
        note: b.conditionNote
          ? `Backfilled · qty ${b.qty} · ${b.conditionNote}`
          : `Backfilled · qty ${b.qty}`,
      }),
    );
  }

  for (const e of state.expenses) {
    const id = `bf:expense:${e.id}`;
    if (existing.has(id)) continue;
    const at = expenseAt(e.date);
    out.push(
      entry({
        id,
        at: at ?? BEFORE_TRACKING_AT,
        kind: 'expense_added',
        setId: e.setId ?? '',
        setName: e.setId ?? 'General',
        undated: at == null,
        price: e.amount,
        cardName: e.note?.trim() || `Expense · $${e.amount}`,
        note: at == null ? `$${e.amount} · reconstructed` : `$${e.amount} · ${e.date}${e.note ? ` · ${e.note}` : ''}`,
      }),
    );
  }

  const counts: Partial<Record<ActivityKind, number>> = {};
  let undated = 0;
  let dated = 0;
  for (const e of out) {
    counts[e.kind] = (counts[e.kind] ?? 0) + 1;
    if (e.undated) undated++;
    else dated++;
  }

  return {
    counts,
    undated,
    dated,
    entries: out,
    noop: out.length === 0,
  };
}

/**
 * Apply backfill to a collection document. Idempotent via deterministic ids.
 * Sets activityBackfilledAt so init skips re-running on this device (other devices
 * still safe: same ids merge by union).
 */
export function applyActivityBackfill(state: CollectionState, now = Date.now()): CollectionState {
  if (state.activityBackfilledAt) return state;
  const { entries } = previewActivityBackfill(state);
  if (!entries.length) {
    return { ...state, activityBackfilledAt: now };
  }
  let activity = state.activity ?? [];
  for (const e of entries) {
    if (activity.some((x) => x.id === e.id)) continue;
    activity = reduceActivity(activity, { type: 'append', entry: e });
  }
  return { ...state, activity, activityBackfilledAt: now };
}
