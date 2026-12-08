// Fetch the small card index for sets whose printed size matches the photo, then the
// printings for the card the user confirms. Uses the same TCGdex catalog the app already has.
import { buildSlots } from '../../data/buildSlots';
import { mapPool } from '../../data/http';
import { cardImage, td } from '../../data/tcgdex';
import type { SetSummary, Slot } from '../../data/types';
import { getRemembered } from '../useSetData';
import { artSignatureFromUrl, artSimilarity } from './artHash';
import type { MatchCard, RankedMatch } from './match';
import { nameSimilarity, rankMatches } from './match';
import { searchCardsByName } from './nameSearch';
import type { ParsedCardText } from './parseOcr';

const MAX_SETS = 24;
/** How many catalog thumbs to hash when ranking by artwork (lazy + cached). */
const ART_CANDIDATE_LIMIT = 18;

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
    const named = await searchCardsByName(parsed.name, byTotal, 40);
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
    ranked = await rankWithOptionalArt(parsed, ranked.matches.map((m) => m.card), artCanvas, ranked.matches);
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
 * Rank OCR / name matches, then blend in perceptual art similarity against catalog
 * thumbnails (lazy-loaded, cached). Returns the top 5 for tap-to-confirm.
 */
export async function rankWithOptionalArt(
  parsed: ParsedCardText,
  cards: MatchCard[],
  artCanvas?: HTMLCanvasElement | null,
  preRanked?: RankedMatch[],
): Promise<{ matches: RankedMatch[]; confidence: ReturnType<typeof rankMatches>['confidence'] }> {
  const ranked = preRanked
    ? { matches: [...preRanked], confidence: confidenceFrom(preRanked) }
    : rankMatches(parsed, cards);
  if (!artCanvas) return { matches: ranked.matches.slice(0, 5), confidence: ranked.confidence };

  try {
    const { artSignatureFromCanvas } = await import('./artHash');
    const probe = artSignatureFromCanvas(artCanvas);
    // Prefer already-ranked rows; fill from the wider candidate pool for name+art search.
    const pool = uniqueById([
      ...ranked.matches.map((m) => m.card),
      ...cards.filter((c) => c.image),
    ]).slice(0, ART_CANDIDATE_LIMIT);

    const scored = await mapPool(pool, 4, async (card) => {
      const prior = ranked.matches.find((m) => m.card.cardId === card.cardId);
      if (!card.image) {
        return {
          card,
          nameScore: prior?.nameScore ?? 0,
          art: 0,
          numberMatch: prior?.numberMatch ?? false,
          totalMatch: prior?.totalMatch ?? false,
          base: prior?.score ?? 0,
        };
      }
      const sig = await artSignatureFromUrl(card.image);
      const art = sig ? artSimilarity(probe, sig) : 0;
      return {
        card,
        nameScore: prior?.nameScore ?? nameHint(parsed.name, card.name),
        art,
        numberMatch: prior?.numberMatch ?? false,
        totalMatch: prior?.totalMatch ?? false,
        base: prior?.score ?? 0,
      };
    });

    const blended: RankedMatch[] = scored.map((row) => {
      // Name typeahead ("Pika") + visual similarity; OCR number stays a soft bonus only.
      const nameWeight = parsed.name && parsed.name.trim().length >= 2 && parsed.total == null ? 0.42 : 0.35;
      const artWeight = parsed.name && parsed.name.trim().length >= 2 && parsed.total == null ? 0.48 : 0.35;
      let score = row.base > 0 ? row.base * 0.55 : 0;
      score += row.nameScore * nameWeight;
      score += row.art * artWeight;
      if (row.numberMatch) score += 0.08;
      if (row.totalMatch) score += 0.06;
      if (row.art >= 0.7 && row.nameScore >= 0.45) score += 0.06;
      return {
        card: row.card,
        score: round(Math.max(0, Math.min(1, score))),
        nameScore: round(row.nameScore),
        artScore: round(row.art),
        numberMatch: row.numberMatch,
        totalMatch: row.totalMatch,
      };
    });

    blended.sort(
      (a, b) =>
        b.score - a.score ||
        (b.artScore ?? 0) - (a.artScore ?? 0) ||
        b.nameScore - a.nameScore ||
        a.card.setName.localeCompare(b.card.setName),
    );
    const matches = blended.filter((m) => m.score >= 0.28 || (m.artScore ?? 0) >= 0.55 || m.nameScore >= 0.55).slice(0, 5);
    // If filters emptied a weak list, still show the top visual/name rows.
    const final = matches.length ? matches : blended.slice(0, 5);
    return { matches: final, confidence: confidenceFrom(final) };
  } catch {
    return { matches: ranked.matches.slice(0, 5), confidence: ranked.confidence };
  }
}

function nameHint(read: string | null | undefined, cardName: string) {
  if (!read) return 0;
  return nameSimilarity(read, cardName);
}

function uniqueById(cards: MatchCard[]): MatchCard[] {
  const seen = new Set<string>();
  const out: MatchCard[] = [];
  for (const card of cards) {
    if (seen.has(card.cardId)) continue;
    seen.add(card.cardId);
    out.push(card);
  }
  return out;
}

function confidenceFrom(matches: RankedMatch[]): ReturnType<typeof rankMatches>['confidence'] {
  const top = matches[0];
  if (!top) return 'low';
  const second = matches[1]?.score ?? 0;
  const gap = top.score - second;
  if (top.numberMatch && top.totalMatch && top.nameScore >= 0.8 && gap >= 0.06) return 'high';
  if ((top.artScore ?? 0) >= 0.75 && top.nameScore >= 0.55 && gap >= 0.04) return 'medium';
  if (top.nameScore >= 0.85 && gap >= 0.05) return 'medium';
  if (top.numberMatch && top.totalMatch && top.nameScore >= 0.45) return 'medium';
  return 'low';
}

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}
