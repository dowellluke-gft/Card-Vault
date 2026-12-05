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

/** Groups that start switched off (tick them under "Back of binder"). */
const OFF_BY_DEFAULT = new Set(['subset:Basic energies', 'promos:Jumbo promos']);

/**
 * Sets laid out like a published master set guide: the default order of the back-of-binder sections, and the
 * sections that start on a fresh page (the first of them that appears does). 30th Celebration follows
 * PokéCottage's guide: main set, Classic Collection, RGB, energies — then, from a new page, promos and variants.
 */
const GUIDE_LAYOUT: Record<string, { order: string[]; newPage: string[] }> = {
  '30th': {
    order: [
      'subset:Classic Collection',
      'lettered:RGB Rare',
      'promos:30th Celebration energies',
      'promos:First Partner promos',
      'promos:30th Celebration promos',
      'promos:30th Celebration variants',
      'promos:Jumbo promos',
    ],
    newPage: ['promos:First Partner promos', 'promos:30th Celebration promos', 'promos:30th Celebration variants', 'promos:Jumbo promos'],
  },
};
/** Bump to put everyone's sections for that set back in the guide's order once (after the guide changes). */
export const GUIDE_LAYOUT_REV: Record<string, number> = { '30th': 1 };

/** Keys of the pockets that start a fresh binder page (empty pockets fill the rest of the page before them). */
export function pageBreakKeys(setId: string, slots: Slot[], isPromoSet: boolean): Set<string> {
  const groups = GUIDE_LAYOUT[setId]?.newPage;
  const first = groups && slots.find((s) => groups.includes(groupOf(s, isPromoSet)));
  return new Set(first ? [first.key] : []);
}

export function isGroupShown(sc: SetCollection, groupId: string): boolean {
  if (groupId === MAIN_GROUP) return true;
  return sc.groupVisibility?.[groupId] ?? !OFF_BY_DEFAULT.has(groupId);
}

interface MemoEntry {
  added: Slot[] | undefined;
  groupOrder: string[] | undefined;
  myPrices: Record<string, number> | undefined;
  groupVisibility: Record<string, boolean> | undefined;
  slots: Slot[];
}
const memo = new WeakMap<SetData, Map<string, MemoEntry>>();

/**
 * Every pocket in the binder, in order. Groups you've switched off are left out — so they don't count toward
 * completion, value or the shopping list — unless `includeHidden` is set.
 */
export function binderSlots(data: SetData, sc: SetCollection, order: BinderOrder = 'card', includeHidden = false): Slot[] {
  let byOrder = memo.get(data);
  if (!byOrder) memo.set(data, (byOrder = new Map()));
  const memoKey = `${order}|${includeHidden}`;
  const hit = byOrder.get(memoKey);
  if (hit && hit.added === sc.added && hit.groupOrder === sc.groupOrder && hit.myPrices === sc.myPrices && hit.groupVisibility === sc.groupVisibility)
    return hit.slots;
  const own = new Set(data.slots.map((s) => s.key));
  const added = (sc.added ?? []).filter((s) => !own.has(s.key));
  let slots = sortSlots([...data.slots, ...added], data.isPromoSet, order);
  if (order === 'card') slots = applyGroupOrder(slots, data.isPromoSet, sc.groupOrder, GUIDE_LAYOUT[data.id]?.order);
  if (!includeHidden) slots = slots.filter((s) => isGroupShown(sc, groupOf(s, data.isPromoSet)));
  // Your own prices replace the market price everywhere (totals, shopping list, pockets).
  const mine = sc.myPrices;
  if (mine && Object.keys(mine).length) {
    slots = slots.map((s) =>
      mine[s.key] != null ? { ...s, marketPrice: s.price, price: mine[s.key], priceSource: 'mine' as const, priceDate: undefined } : s,
    );
  }
  byOrder.set(memoKey, { added: sc.added, groupOrder: sc.groupOrder, myPrices: sc.myPrices, groupVisibility: sc.groupVisibility, slots });
  return slots;
}

/** Every group at the back of the binder (switched on or off), in their current order, with pocket counts. */
export function backGroups(data: SetData, sc: SetCollection): { id: string; label: string; count: number; shown: boolean }[] {
  const counts = new Map<string, number>();
  for (const s of binderSlots(data, sc, 'card', true)) {
    const g = groupOf(s, data.isPromoSet);
    if (g !== MAIN_GROUP) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  return [...counts].map(([id, count]) => ({ id, label: groupLabel(id), count, shown: isGroupShown(sc, id) }));
}

/** Main set first, then the back groups in your order (groups you haven't placed keep their default position). */
function applyGroupOrder(slots: Slot[], isPromoSet: boolean, groupOrder: string[] | undefined, guide?: string[]): Slot[] {
  const groups = new Map<string, Slot[]>();
  for (const s of slots) {
    const g = groupOf(s, isPromoSet);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(s);
  }
  // Default: subsets and promos in their natural order, optional extras (energies) at the very back.
  const keys = [...groups.keys()].filter((g) => g !== MAIN_GROUP);
  const rank = (g: string) => (guide?.includes(g) ? guide.indexOf(g) : (guide?.length ?? 0) + (OFF_BY_DEFAULT.has(g) ? 1 : 0));
  const defaults = keys.map((g, i) => ({ g, i })).sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i).map((x) => x.g);
  const chosen = (groupOrder ?? []).filter((g) => groups.has(g) && g !== MAIN_GROUP);
  const rest = defaults.filter((g) => !chosen.includes(g));
  return [...(groups.get(MAIN_GROUP) ?? []), ...[...chosen, ...rest].flatMap((g) => groups.get(g)!)];
}
