// Fetch the small card index for sets whose printed size matches the photo, then the
// printings for the card the user confirms. Uses the same TCGdex catalog the app already has.
import { buildSlots } from '../../data/buildSlots';
import { mapPool } from '../../data/http';
import { cardImage, td } from '../../data/tcgdex';
import type { SetSummary, Slot } from '../../data/types';
import { getRemembered } from '../useSetData';
import type { MatchCard } from './match';
import type { ParsedCardText } from './parseOcr';

const MAX_SETS = 24;

/** Sets that print this total. Started binders are searched first. */
export function candidateSets(sets: SetSummary[], parsed: ParsedCardText, startedIds?: ReadonlySet<string>): SetSummary[] {
  if (parsed.total == null) return [];
  const official = sets.filter((s) => s.official === parsed.total);
  const pool = official.length ? official : sets.filter((s) => s.total === parsed.total);
  return [...pool]
    .sort((a, b) => {
      const aStarted = startedIds?.has(a.id) ? 0 : 1;
      const bStarted = startedIds?.has(b.id) ? 0 : 1;
      if (aStarted !== bStarted) return aStarted - bStarted;
      return b.order - a.order;
    })
    .slice(0, MAX_SETS);
}

export async function lookupCandidates(
  sets: SetSummary[],
  parsed: ParsedCardText,
  startedIds?: ReadonlySet<string>,
): Promise<MatchCard[]> {
  const pool = candidateSets(sets, parsed, startedIds);
  const cards: MatchCard[] = [];
  const need: SetSummary[] = [];
  for (const summary of pool) {
    const remembered = getRemembered(summary.id);
    if (remembered) cards.push(...cardsFromSlots(remembered.id, remembered.name, remembered.official, remembered.total, remembered.slots));
    else need.push(summary);
  }
  const loaded = await mapPool(need, 4, async (summary) => {
    try {
      return await td.set(summary.id);
    } catch {
      return null;
    }
  });
  for (const set of loaded) {
    if (!set) continue;
    const summary = need.find((s) => s.id === set.id);
    cards.push(
      ...set.cards.map((c) => ({
        setId: set.id,
        setName: set.name,
        official: set.cardCount?.official ?? summary?.official ?? 0,
        total: set.cardCount?.total ?? summary?.total ?? 0,
        cardId: c.id,
        localId: c.localId,
        name: c.name,
        image: c.image ? cardImage(c.image, 'low') : undefined,
      })),
    );
  }
  return cards;
}

function cardsFromSlots(setId: string, setName: string, official: number, total: number, slots: Slot[]): MatchCard[] {
  const seen = new Set<string>();
  const out: MatchCard[] = [];
  for (const slot of slots) {
    if (seen.has(slot.cardId)) continue;
    seen.add(slot.cardId);
    out.push({
      setId,
      setName,
      official,
      total,
      cardId: slot.cardId,
      localId: slot.localId,
      name: slot.name,
      image: slot.image,
    });
  }
  return out;
}

export async function loadCardVariants(cardId: string, isPromoSet: boolean): Promise<Slot[]> {
  const card = await td.card(cardId);
  return buildSlots(card, isPromoSet);
}
