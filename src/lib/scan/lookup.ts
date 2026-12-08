// Fetch the small card index for sets whose printed size matches the photo, then the
// printings for the card the user confirms. Uses the same TCGdex catalog the app already has.
import { buildSlots } from '../../data/buildSlots';
import { mapPool } from '../../data/http';
import { cardImage, td } from '../../data/tcgdex';
import type { SetSummary, Slot } from '../../data/types';
import { getRemembered } from '../useSetData';
import { artSignatureFromUrl, artSimilarity } from './artHash';
import type { MatchCard, RankedMatch } from './match';
import { rankMatches } from './match';
import { searchCardsByName } from './nameSearch';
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
  const byTotal = parsed.total != null ? await loadByTotal(sets, parsed, startedIds) : [];
  if (parsed.name && parsed.name.trim().length >= 2) {
    const named = await searchCardsByName(parsed.name, byTotal, 30);
    const enriched = named.map((hit) => enrichSet(hit.card, sets));
    if (parsed.total != null) {
      // Prefer cards that also match the printed size when we have one.
      const matchedTotal = enriched.filter((c) => c.official === parsed.total || c.total === parsed.total);
      if (matchedTotal.length) return uniqueCards([...matchedTotal, ...byTotal, ...enriched]);
    }
    return uniqueCards([...enriched, ...byTotal]);
  }
  return byTotal;
}

/** Rank OCR/total matches, and if those are empty fall back to raw name-search hits. */
export async function lookupRanked(
  sets: SetSummary[],
  parsed: ParsedCardText,
  startedIds?: ReadonlySet<string>,
  artCanvas?: HTMLCanvasElement | null,
): Promise<{ matches: RankedMatch[]; confidence: ReturnType<typeof rankMatches>['confidence'] }> {
  const cards = await lookupCandidates(sets, parsed, startedIds);
  let ranked = await rankWithOptionalArt(parsed, cards, artCanvas);
  if (ranked.matches.length === 0 && parsed.name && parsed.name.trim().length >= 2) {
    const named = await searchCardsByName(parsed.name, cards, 24);
    ranked = {
      matches: named.map((hit) => ({
        card: enrichSet(hit.card, sets),
        score: hit.score,
        nameScore: hit.score,
        numberMatch: false,
        totalMatch: false,
      })),
      confidence: named[0]?.score >= 0.85 ? 'medium' : 'low',
    };
  }
  return ranked;
}

async function loadByTotal(sets: SetSummary[], parsed: ParsedCardText, startedIds?: ReadonlySet<string>) {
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

function enrichSet(card: MatchCard, sets: SetSummary[]): MatchCard {
  const summary = sets.find((s) => s.id === card.setId);
  if (!summary) return card;
  return {
    ...card,
    setName: summary.name,
    official: summary.official || card.official,
    total: summary.total || card.total,
  };
}

function uniqueCards(cards: MatchCard[]): MatchCard[] {
  const seen = new Set<string>();
  const out: MatchCard[] = [];
  for (const card of cards) {
    if (seen.has(card.cardId)) continue;
    seen.add(card.cardId);
    out.push(card);
  }
  return out;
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

/**
 * Rank OCR matches, then optionally nudge with a cheap art hash against a few
 * thumbnail URLs (never more than a handful of downloads).
 */
export async function rankWithOptionalArt(
  parsed: ParsedCardText,
  cards: MatchCard[],
  artCanvas?: HTMLCanvasElement | null,
): Promise<{ matches: RankedMatch[]; confidence: ReturnType<typeof rankMatches>['confidence'] }> {
  const ranked = rankMatches(parsed, cards);
  if (!artCanvas || ranked.matches.length === 0) return ranked;
  try {
    const { artSignatureFromCanvas } = await import('./artHash');
    const probe = artSignatureFromCanvas(artCanvas);
    const top = ranked.matches.slice(0, 6);
    const scored = await mapPool(top, 3, async (match) => {
      if (!match.card.image) return { match, art: 0 };
      const sig = await artSignatureFromUrl(match.card.image);
      return { match, art: sig ? artSimilarity(probe, sig) : 0 };
    });
    for (const row of scored) {
      if (row.art >= 0.55) row.match.score = Math.min(1, row.match.score + 0.08 * row.art);
    }
    ranked.matches.sort((a, b) => b.score - a.score || b.nameScore - a.nameScore);
    return ranked;
  } catch {
    return ranked;
  }
}
