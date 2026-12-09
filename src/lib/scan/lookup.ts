// Fetch candidates by set total / set code / name, expand to catalog printings,
// and rank with art + set-symbol cues. Confirm UI always picks the printing.

import { buildSlots } from '../../data/buildSlots';
import { mapPool } from '../../data/http';
import { cardImage, td } from '../../data/tcgdex';
import type { SetSummary, Slot } from '../../data/types';
import { getRemembered } from '../useSetData';
import { applyIdentityToMatches, identifyFromOcr } from './cardIdentity';
import { celebrationBindingFromIndex } from './celebrationIndex';
import { artSignatureFromUrl, artSimilarity } from './artHash';
import type { MatchCard, MatchConfidence, RankedMatch } from './match';
import { nameSimilarity, needsPrintingPicker, rankMatches } from './match';
import { searchCardsByName } from './nameSearch';
import type { ParsedCardText } from './parseOcr';
import { printCuesFromCanvas, setSymbolSignatureFromCanvas, setSymbolSignatureFromUrl, symbolSimilarity, variantCueScore } from './printCues';
import { setIdsForCode } from './setCodes';

const MAX_SETS = 24;
const ART_CANDIDATE_LIMIT = 18;
const PRINTING_CARD_LIMIT = 5;

/** Sets that match printed total and/or set code. Started binders first. */
export function candidateSets(sets: SetSummary[], parsed: ParsedCardText, startedIds?: ReadonlySet<string>): SetSummary[] {
  const codeIds = new Set<string>(parsed.setCode ? setIdsForCode(parsed.setCode) : []);
  if (parsed.collectionIndex != null) codeIds.add('30th');
  let pool: SetSummary[] = [];

  if (parsed.collectionIndex != null) {
    pool = sets.filter((s) => s.id === '30th' || s.id === '30th-c');
  }
  if (codeIds.size) {
    const byCode = sets.filter((s) => codeIds.has(s.id));
    pool = uniqueSummaries([...pool, ...byCode]);
  }
  if (parsed.total != null) {
    const byTotal = sets.filter((s) => s.official === parsed.total || s.total === parsed.total);
    if (pool.length) {
      // Prefer intersection; keep code-only hits when total OCR is wrong.
      const both = pool.filter((s) => s.official === parsed.total || s.total === parsed.total);
      pool = both.length ? both : [...pool, ...byTotal.filter((s) => !pool.some((p) => p.id === s.id))];
    } else {
      const official = byTotal.filter((s) => s.official === parsed.total);
      pool = official.length ? official : byTotal;
    }
  }
  if (!pool.length && parsed.isPromo) {
    pool = sets.filter((s) => s.isPromoSet);
  }
  if (!pool.length) return [];

  return [...pool]
    .sort((a, b) => {
      const aStarted = startedIds?.has(a.id) ? 0 : 1;
      const bStarted = startedIds?.has(b.id) ? 0 : 1;
      if (aStarted !== bStarted) return aStarted - bStarted;
      const aCode = codeIds.has(a.id) ? 0 : 1;
      const bCode = codeIds.has(b.id) ? 0 : 1;
      if (aCode !== bCode) return aCode - bCode;
      return b.order - a.order;
    })
    .slice(0, MAX_SETS);
}

export async function lookupCandidates(
  sets: SetSummary[],
  parsed: ParsedCardText,
  startedIds?: ReadonlySet<string>,
): Promise<MatchCard[]> {
  // Celebration index alone should still pull the 30th set (and mapped card).
  const celebration = parsed.collectionIndex != null ? celebrationBindingFromIndex(parsed.collectionIndex) : null;
  const wantSets =
    parsed.total != null || parsed.setCode || parsed.isPromo || !!celebration
      ? await loadBySetHints(sets, parsed, startedIds)
      : [];
  let bySet = wantSets;
  if (celebration) {
    const thirtieth = sets.find((s) => s.id === '30th');
    if (thirtieth && !bySet.some((c) => c.setId === '30th')) {
      const extra = await loadBySetHints(sets, { ...parsed, setCode: '30C', total: 128 }, startedIds);
      bySet = uniqueCards([...extra, ...bySet]);
    }
  }
  if (parsed.name && parsed.name.trim().length >= 2) {
    const named = await searchCardsByName(parsed.name, bySet, 40);
    const enriched = named.map((hit) => enrichSet(hit.card, sets));
    if (parsed.total != null || parsed.setCode || celebration) {
      const matched = enriched.filter((c) => {
        if (parsed.total != null && (c.official === parsed.total || c.total === parsed.total)) return true;
        if (parsed.setCode && setIdsForCode(parsed.setCode).includes(c.setId)) return true;
        if (celebration && c.cardId === celebration.cardId) return true;
        return false;
      });
      if (matched.length) return uniqueCards([...matched, ...bySet, ...enriched]);
    }
    return uniqueCards([...enriched, ...bySet]);
  }
  return bySet;
}

export interface LookupRankedResult {
  matches: RankedMatch[];
  confidence: MatchConfidence;
  needsPicker: boolean;
  /** False when identity signals conflict — UI should show "No confident match". */
  confidentMatch: boolean;
  identityReason?: string;
}

/** Rank OCR/total/set-code matches, expand top cards into printings, blend art + symbol. */
export async function lookupRanked(
  sets: SetSummary[],
  parsed: ParsedCardText,
  startedIds?: ReadonlySet<string>,
  artCanvas?: HTMLCanvasElement | null,
): Promise<LookupRankedResult> {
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
        setMatch: false,
        nameMatch: hit.score >= 0.72,
        symbolMatch: false,
      })),
      confidence: named[0]?.score >= 0.85 ? 'medium' : 'low',
    };
    ranked = await rankWithOptionalArt(parsed, ranked.matches.map((m) => m.card), artCanvas, ranked.matches);
  }

  // Celebration stamp alone (or with a failed crop) — always surface the mapped Pikachu.
  if (ranked.matches.length === 0 && parsed.collectionIndex != null) {
    const binding = celebrationBindingFromIndex(parsed.collectionIndex);
    if (binding) {
      const soft: MatchCard = {
        setId: binding.setId,
        setName: '30th Celebration',
        official: binding.originalTotal,
        total: 161,
        cardId: binding.cardId,
        localId: binding.localId,
        name: binding.name,
      };
      ranked = {
        matches: [
          {
            card: soft,
            score: 0.4,
            nameScore: parsed.name ? nameSimilarity(parsed.name, binding.name) : 0.5,
            numberMatch: parsed.number === binding.originalNumber,
            totalMatch: parsed.total === binding.originalTotal,
            setMatch: true,
            nameMatch: !parsed.name || nameSimilarity(parsed.name, binding.name) >= 0.72,
            symbolMatch: false,
          },
        ],
        confidence: 'low',
      };
    }
  }

  // When name OCR is empty/garbage, fall back to art-hash ranking over a wider pool.
  if (ranked.matches.length === 0 && artCanvas && !parsed.name) {
    const broad = await loadArtFallbackPool(sets, startedIds);
    ranked = await rankWithOptionalArt(parsed, broad, artCanvas);
  }

  // Last resort: name-only catalog search so the UI never ends on an empty list when we read a name.
  if (ranked.matches.length === 0 && parsed.name && parsed.name.trim().length >= 2) {
    const named = await searchCardsByName(parsed.name, [], 12);
    ranked = {
      matches: named.map((hit) => ({
        card: enrichSet(hit.card, sets),
        score: Math.min(0.45, hit.score),
        nameScore: hit.score,
        numberMatch: false,
        totalMatch: false,
        setMatch: false,
        nameMatch: hit.score >= 0.72,
        symbolMatch: false,
      })),
      confidence: 'low',
    };
  }

  const identity = identifyFromOcr({
    numberText: parsed.rawNumber,
    nameText: parsed.rawName || parsed.name || '',
  });
  // Prefer the live confirm fields over re-OCR of raw strings.
  identity.parsed = parsed;
  identity.name = parsed.name;
  identity.number = parsed.number;
  identity.total = parsed.total;
  identity.collectionIndex = parsed.collectionIndex ?? identity.collectionIndex;
  identity.setCode = parsed.setCode || identity.setCode;

  const gated = applyIdentityToMatches(identity, ranked.matches);
  const pool = gated.matches.length ? gated.matches : ranked.matches;
  const withPrintings = await expandToPrintings(pool, parsed, artCanvas, sets);
  const confidence = gated.confident ? confidenceFrom(withPrintings) : 'low';
  const slice = withPrintings.slice(0, 5);
  return {
    matches: slice,
    confidence,
    needsPicker: !gated.confident || needsPrintingPicker(slice, confidence),
    confidentMatch: gated.confident,
    identityReason: gated.reason,
  };
}

async function loadArtFallbackPool(sets: SetSummary[], startedIds?: ReadonlySet<string>) {
  const prefer = [...sets]
    .sort((a, b) => {
      const aStarted = startedIds?.has(a.id) ? 0 : 1;
      const bStarted = startedIds?.has(b.id) ? 0 : 1;
      if (aStarted !== bStarted) return aStarted - bStarted;
      return b.order - a.order;
    })
    .slice(0, 6);
  const parsed: ParsedCardText = {
    number: null,
    prefix: '',
    total: null,
    name: null,
    setCode: '',
    regulationMark: '',
    isPromo: false,
    collectionIndex: null,
    rawNumber: '',
    rawName: '',
  };
  // Reuse set loader by faking totals from each preferred set.
  const cards: MatchCard[] = [];
  for (const summary of prefer) {
    const part = await loadBySetHints(sets, { ...parsed, total: summary.official || summary.total, setCode: '' }, startedIds);
    cards.push(...part);
  }
  return uniqueCards(cards).slice(0, 80);
}

async function loadBySetHints(sets: SetSummary[], parsed: ParsedCardText, startedIds?: ReadonlySet<string>) {
  const pool = candidateSets(sets, parsed, startedIds);
  const cards: MatchCard[] = [];
  const need: SetSummary[] = [];
  for (const summary of pool) {
    const remembered = getRemembered(summary.id);
    if (remembered) {
      cards.push(
        ...cardsFromSlots(remembered.id, remembered.name, remembered.official, remembered.total, remembered.slots, summary),
      );
    } else need.push(summary);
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
    const abbreviation = set.abbreviation?.official ?? summary?.id;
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
        setSymbol: summary?.symbol,
        abbreviation: typeof abbreviation === 'string' ? abbreviation : undefined,
        isPromoSet: summary?.isPromoSet,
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
    setSymbol: card.setSymbol ?? summary.symbol,
    isPromoSet: card.isPromoSet ?? summary.isPromoSet,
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

function uniqueSummaries(list: SetSummary[]): SetSummary[] {
  const seen = new Set<string>();
  const out: SetSummary[] = [];
  for (const s of list) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  return out;
}

function cardsFromSlots(
  setId: string,
  setName: string,
  official: number,
  total: number,
  slots: Slot[],
  summary?: SetSummary,
): MatchCard[] {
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
      setSymbol: summary?.symbol,
      isPromoSet: summary?.isPromoSet,
    });
  }
  return out;
}

export async function loadCardVariants(cardId: string, isPromoSet: boolean): Promise<Slot[]> {
  const card = await td.card(cardId);
  return buildSlots(card, isPromoSet);
}

/**
 * Rank OCR / name matches, then blend in perceptual art similarity and set-symbol
 * hashes against catalog assets (lazy-loaded, cached).
 */
export async function rankWithOptionalArt(
  parsed: ParsedCardText,
  cards: MatchCard[],
  artCanvas?: HTMLCanvasElement | null,
  preRanked?: RankedMatch[],
): Promise<{ matches: RankedMatch[]; confidence: MatchConfidence }> {
  const ranked = preRanked
    ? { matches: [...preRanked], confidence: confidenceFrom(preRanked) }
    : rankMatches(parsed, cards);
  if (!artCanvas) return { matches: ranked.matches.slice(0, 8), confidence: ranked.confidence };

  try {
    const { artSignatureFromCanvas } = await import('./artHash');
    const probe = artSignatureFromCanvas(artCanvas);
    const symbolProbe = setSymbolSignatureFromCanvas(artCanvas);
    const pool = uniqueById([...ranked.matches.map((m) => m.card), ...cards.filter((c) => c.image)]).slice(
      0,
      ART_CANDIDATE_LIMIT,
    );

    const scored = await mapPool(pool, 4, async (card) => {
      const prior = ranked.matches.find((m) => m.card.cardId === card.cardId);
      let art = 0;
      let symbol = 0;
      if (card.image) {
        const sig = await artSignatureFromUrl(card.image);
        art = sig ? artSimilarity(probe, sig) : 0;
      }
      if (card.setSymbol) {
        const sym = await setSymbolSignatureFromUrl(card.setSymbol);
        symbol = sym ? symbolSimilarity(symbolProbe, sym) : 0;
      }
      return {
        card,
        nameScore: prior?.nameScore ?? nameHint(parsed.name, card.name),
        art,
        symbol,
        numberMatch: prior?.numberMatch ?? false,
        totalMatch: prior?.totalMatch ?? false,
        setMatch: prior?.setMatch ?? false,
        nameMatch: prior?.nameMatch ?? false,
        base: prior?.score ?? 0,
      };
    });

    const blended: RankedMatch[] = scored.map((row) => {
      const nameWeight = parsed.name && parsed.name.trim().length >= 2 && parsed.total == null ? 0.38 : 0.32;
      const artWeight = 0.28;
      const symbolWeight = 0.22;
      let score = row.base > 0 ? row.base * 0.5 : 0;
      score += row.nameScore * nameWeight;
      score += row.art * artWeight;
      score += row.symbol * symbolWeight;
      if (row.numberMatch) score += 0.06;
      if (row.totalMatch) score += 0.05;
      if (row.setMatch) score += 0.06;
      if (row.symbol >= 0.7) score += 0.08;
      if (row.art >= 0.7 && row.nameScore >= 0.45) score += 0.05;
      const symbolMatch = row.symbol >= 0.62;
      return {
        card: row.card,
        score: round(Math.max(0, Math.min(1, score))),
        nameScore: round(row.nameScore),
        artScore: round(row.art),
        symbolScore: round(row.symbol),
        numberMatch: row.numberMatch,
        totalMatch: row.totalMatch,
        setMatch: row.setMatch || symbolMatch,
        nameMatch: row.nameMatch || row.nameScore >= 0.72,
        symbolMatch,
      };
    });

    blended.sort(
      (a, b) =>
        b.score - a.score ||
        (b.symbolScore ?? 0) - (a.symbolScore ?? 0) ||
        (b.artScore ?? 0) - (a.artScore ?? 0) ||
        b.nameScore - a.nameScore ||
        a.card.setName.localeCompare(b.card.setName),
    );
    const matches = blended
      .filter((m) => m.score >= 0.28 || (m.artScore ?? 0) >= 0.55 || (m.symbolScore ?? 0) >= 0.6 || m.nameScore >= 0.55)
      .slice(0, 8);
    const final = matches.length ? matches : blended.slice(0, 8);
    return { matches: final, confidence: confidenceFrom(final) };
  } catch {
    return { matches: ranked.matches.slice(0, 8), confidence: ranked.confidence };
  }
}

/** Expand top card hits into specific catalog printings (Holo / Reverse / Promo…). */
async function expandToPrintings(
  matches: RankedMatch[],
  parsed: ParsedCardText,
  artCanvas: HTMLCanvasElement | null | undefined,
  sets: SetSummary[],
): Promise<RankedMatch[]> {
  if (!matches.length) return [];
  const cues = artCanvas ? printCuesFromCanvas(artCanvas) : null;
  const topCards = uniqueById(matches.map((m) => m.card)).slice(0, PRINTING_CARD_LIMIT);

  const expanded = await mapPool(topCards, 3, async (card) => {
    const prior = matches.find((m) => m.card.cardId === card.cardId)!;
    const promo = sets.find((s) => s.id === card.setId)?.isPromoSet ?? card.isPromoSet ?? false;
    try {
      const slots = await loadCardVariants(card.cardId, promo);
      if (!slots.length) return [{ ...prior, printing: undefined }];
      return slots.map((slot) => {
        const cue = variantCueScore(slot.variantKey, slot.variantLabel, cues, parsed.isPromo);
        return {
          ...prior,
          card: {
            ...card,
            image: slot.image ?? card.image,
          },
          score: round(Math.max(0, Math.min(1, prior.score + cue))),
          printing: {
            slotKey: slot.key,
            variantKey: slot.variantKey,
            variantLabel: slot.variantLabel,
            image: slot.image,
            promo: slot.promo,
          },
        } satisfies RankedMatch;
      });
    } catch {
      return [{ ...prior }];
    }
  });

  const flat = expanded.flat();
  // Group: keep best printings overall, preferring diversity of cards then variants.
  flat.sort(
    (a, b) =>
      b.score - a.score ||
      (b.symbolScore ?? 0) - (a.symbolScore ?? 0) ||
      a.card.setName.localeCompare(b.card.setName) ||
      (a.printing?.variantLabel ?? '').localeCompare(b.printing?.variantLabel ?? ''),
  );
  return flat;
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

function confidenceFrom(matches: RankedMatch[]): MatchConfidence {
  const top = matches[0];
  if (!top) return 'low';
  const second = matches[1]?.score ?? 0;
  const gap = top.score - second;
  if (top.numberMatch && top.setMatch && top.nameMatch && gap >= 0.06) return 'high';
  if ((top.symbolScore ?? 0) >= 0.7 && top.numberMatch && gap >= 0.04) return 'medium';
  if ((top.artScore ?? 0) >= 0.75 && top.nameScore >= 0.55 && gap >= 0.04) return 'medium';
  if (top.nameScore >= 0.85 && gap >= 0.05) return 'medium';
  if (top.numberMatch && top.totalMatch && top.nameScore >= 0.45) return 'medium';
  return 'low';
}

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}
