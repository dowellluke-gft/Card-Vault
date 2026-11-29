// Every pocket in a set's binder: the set's own cards plus any you added (promos / hand-entered cards).
import { sortSlots } from '../data/buildSlots';
import type { SetData, Slot } from '../data/types';
import type { BinderOrder, SetCollection } from './types';

const memo = new WeakMap<SetData, Map<string, { added: Slot[] | undefined; slots: Slot[] }>>();

export function binderSlots(data: SetData, sc: SetCollection, order: BinderOrder = 'card'): Slot[] {
  let byOrder = memo.get(data);
  if (!byOrder) memo.set(data, (byOrder = new Map()));
  const hit = byOrder.get(order);
  if (hit && hit.added === sc.added) return hit.slots;
  const own = new Set(data.slots.map((s) => s.key));
  const added = (sc.added ?? []).filter((s) => !own.has(s.key));
  const slots = sortSlots([...data.slots, ...added], data.isPromoSet, order);
  byOrder.set(order, { added: sc.added, slots });
  return slots;
}
