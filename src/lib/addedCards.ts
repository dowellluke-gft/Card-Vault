// Pulling cards from other sets (usually Black Star Promos) into a set's binder, and keeping their prices fresh.
import { buildSlots } from '../data/buildSlots';
import { mapPool } from '../data/http';
import { td } from '../data/tcgdex';
import type { Slot } from '../data/types';
import { getState, updateAddedSlots } from '../store/collection';

/** Downloads one card and returns a slot per variant, tagged as added from `fromSetName`. */
export async function fetchCardSlots(cardId: string, fromSetName: string): Promise<Slot[]> {
  const card = await td.card(cardId);
  return buildSlots(card, true).map((s) => ({ ...s, addedFrom: fromSetName, promo: true, section: 3 as const }));
}

/** Re-downloads prices for cards pulled in from other sets (hand-entered cards keep your price). */
export async function refreshAddedCards(setId: string): Promise<void> {
  const added = getState().sets[setId]?.added ?? [];
  const byCard = new Map<string, Slot>();
  for (const s of added) if (!s.custom && !byCard.has(s.cardId)) byCard.set(s.cardId, s);
  if (!byCard.size) return;
  const fresh = await mapPool([...byCard.values()], 4, async (s) => {
    try {
      return await fetchCardSlots(s.cardId, s.addedFrom ?? '');
    } catch {
      return [];
    }
  });
  updateAddedSlots(setId, fresh.flat());
}

let customSeq = 0;
/** A card typed in by hand because it isn't in the card database. */
export function customSlot(setId: string, input: { number: string; name: string; variant: string; rarity: string; price: number | null }): Slot {
  const id = `${setId}-custom-${Date.now().toString(36)}${(customSeq++).toString(36)}`;
  return {
    key: `${id}|custom`,
    cardId: id,
    localId: input.number.trim() || '—',
    name: input.name.trim(),
    rarity: input.rarity.trim() || 'Unknown',
    variantKey: 'custom',
    variantLabel: input.variant.trim() || 'Normal',
    price: input.price,
    priceSource: undefined,
    promo: true,
    section: 3,
    sort: 0,
    custom: true,
  };
}
