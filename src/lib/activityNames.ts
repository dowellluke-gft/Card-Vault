// Fills in card, set and product names for activity rows that were logged with ids only.
import type { SealedData } from '../data/sealed';
import type { Slot } from '../data/types';
import type { ActivityEntry } from '../store/activity';

export const UNKNOWN_CARD = 'Card name not loaded yet';
export const UNKNOWN_SET = 'Set name not loaded yet';

export interface ActivityNameSources {
  setName: (setId: string) => string | undefined;
  slotsBySet: Record<string, Slot[] | undefined>;
  sealedBySet: Record<string, SealedData | null | undefined>;
}

export const needsCardName = (e: ActivityEntry) => !!e.slotKey && (!e.cardName || e.cardName === e.slotKey);
export const needsSealedName = (e: ActivityEntry) => !!e.sealedId && (!e.sealedName || e.sealedName === `Product ${e.sealedId}`);

export function withActivityNames(log: ActivityEntry[], src: ActivityNameSources): ActivityEntry[] {
  const indexes = new Map<string, { byKey: Map<string, Slot>; byCard: Map<string, Slot> }>();
  const slotsOf = (setId: string) => {
    let index = indexes.get(setId);
    if (!index) {
      const slots = src.slotsBySet[setId] ?? [];
      index = { byKey: new Map(slots.map((s) => [s.key, s])), byCard: new Map(slots.map((s) => [s.cardId, s])) };
      indexes.set(setId, index);
    }
    return index;
  };

  return log.map((e) => {
    const patch: Partial<ActivityEntry> = {};
    if (!e.setId) {
      if (!e.setName) patch.setName = 'General';
    } else if (!e.setName || e.setName === e.setId) {
      patch.setName = src.setName(e.setId) ?? UNKNOWN_SET;
    }
    if (needsCardName(e)) {
      const { byKey, byCard } = slotsOf(e.setId);
      const exact = byKey.get(e.slotKey!);
      // The printing may have been renamed since; the card itself is still the same.
      const slot = exact ?? byCard.get(e.slotKey!.split('|')[0]);
      patch.cardName = slot?.name ?? UNKNOWN_CARD;
      if (slot) {
        patch.localId = e.localId ?? slot.localId;
        patch.rarity = e.rarity ?? slot.rarity;
        if (exact) patch.variantLabel = e.variantLabel ?? exact.variantLabel;
      }
    }
    if (needsSealedName(e)) {
      patch.sealedName = src.sealedBySet[e.setId]?.products.find((p) => String(p.id) === e.sealedId)?.name ?? 'Sealed product';
    }
    return Object.keys(patch).length ? { ...e, ...patch } : e;
  });
}
