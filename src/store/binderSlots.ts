// Every pocket in a set's binder: the set's own cards plus any you added (promos / hand-entered cards),
// with the groups at the back of the binder in the order you chose.
import { sortSlots } from '../data/buildSlots';
import type { SetData, Slot } from '../data/types';
import type { BinderOrder, SetCollection } from './types';

export const MAIN_GROUP = 'main';
export const ADDED_GROUP = 'added';
export const STAMPED_GROUP = 'stamped';

/** Which group of the binder a slot belongs to. Everything except the main set can be reordered. */
export function groupOf(s: Slot, isPromoSet: boolean): string {
  if (s.custom || (s.addedFrom && !s.promoGroup)) return ADDED_GROUP;
  if (s.promoGroup) return `promos:${s.promoGroup}`;
  if (s.subset) return `subset:${s.subset}`;
  if (s.promo && !isPromoSet) return STAMPED_GROUP;
  // Cards numbered with letters only (e.g. the R / G / B Mews) are their own movable group, named by rarity.
  if (!isPromoSet && !/\d/.test(s.localId)) return `lettered:${s.rarity}`;
  return MAIN_GROUP;
}

export function groupLabel(id: string): string {
  if (id === ADDED_GROUP) return 'Cards you added';
  if (id === STAMPED_GROUP) return 'Stamped promo versions';
  if (id.startsWith('lettered:')) {
    const rarity = id.slice('lettered:'.length);
    return rarity && rarity !== 'Unknown' ? `${rarity} cards` : 'Lettered cards';
  }
  return id.replace(/^(promos|subset):/, '');
}

const memo = new WeakMap<
  SetData,
  Map<string, { added: Slot[] | undefined; groupOrder: string[] | undefined; myPrices: Record<string, number> | undefined; slots: Slot[] }>
>();

export function binderSlots(data: SetData, sc: SetCollection, order: BinderOrder = 'card'): Slot[] {
  let byOrder = memo.get(data);
  if (!byOrder) memo.set(data, (byOrder = new Map()));
  const hit = byOrder.get(order);
  if (hit && hit.added === sc.added && hit.groupOrder === sc.groupOrder && hit.myPrices === sc.myPrices) return hit.slots;
  const own = new Set(data.slots.map((s) => s.key));
  const added = (sc.added ?? []).filter((s) => !own.has(s.key));
  let slots = sortSlots([...data.slots, ...added], data.isPromoSet, order);
  if (order === 'card') slots = applyGroupOrder(slots, data.isPromoSet, sc.groupOrder);
  // Your own prices replace the market price everywhere (totals, shopping list, pockets).
  const mine = sc.myPrices;
  if (mine && Object.keys(mine).length) {
    slots = slots.map((s) =>
      mine[s.key] != null ? { ...s, marketPrice: s.price, price: mine[s.key], priceSource: 'mine' as const, priceDate: undefined } : s,
    );
  }
  byOrder.set(order, { added: sc.added, groupOrder: sc.groupOrder, myPrices: sc.myPrices, slots });
  return slots;
}

/** The groups at the back of the binder, in their current order, with card counts. */
export function backGroups(data: SetData, sc: SetCollection): { id: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const s of binderSlots(data, sc, 'card')) {
    const g = groupOf(s, data.isPromoSet);
    if (g !== MAIN_GROUP) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  return [...counts].map(([id, count]) => ({ id, label: groupLabel(id), count }));
}

/** Main set first, then the back groups in your order (groups you haven't placed keep their default position). */
function applyGroupOrder(slots: Slot[], isPromoSet: boolean, groupOrder: string[] | undefined): Slot[] {
  const groups = new Map<string, Slot[]>();
  for (const s of slots) {
    const g = groupOf(s, isPromoSet);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(s);
  }
  const defaults = [...groups.keys()].filter((g) => g !== MAIN_GROUP);
  const chosen = (groupOrder ?? []).filter((g) => groups.has(g) && g !== MAIN_GROUP);
  const rest = defaults.filter((g) => !chosen.includes(g));
  return [...(groups.get(MAIN_GROUP) ?? []), ...[...chosen, ...rest].flatMap((g) => groups.get(g)!)];
}
