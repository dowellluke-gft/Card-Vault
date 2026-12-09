// Rank catalog cards / printings against a parsed photo. Number + set total + set
// code narrow the set; name and print cues break ties. Never auto-adds.

import { celebrationBindingFromIndex, celebrationIndexFromLocalId } from './celebrationIndex';
import type { ParsedCardText } from './parseOcr';
import { setIdsForCode } from './setCodes';

export interface MatchCard {
  setId: string;
  setName: string;
  /** Printed set size (official count on the card). */
  official: number;
  /** Cards in the set including secrets. */
  total: number;
  cardId: string;
  localId: string;
  name: string;
  image?: string;
  /** TCGdex set symbol asset URL, when known. */
  setSymbol?: string;
  /** Official printed abbreviation (SVI, MEP…), when known. */
  abbreviation?: string;
  /** Promo / Black Star set. */
  isPromoSet?: boolean;
}

export interface MatchPrinting {
  slotKey: string;
  variantKey: string;
  variantLabel: string;
  image?: string;
  promo: boolean;
}

export interface VerifyChips {
  name: boolean;
  number: boolean;
  set: boolean;
  symbol: boolean;
  /** 30th Celebration NN/30 stamp matched the binder collection index. */
  collectionIndex: boolean;
}

export interface RankedMatch {
  card: MatchCard;
  /** 0–1, higher is better. */
  score: number;
  nameScore: number;
  /** Optional perceptual-art similarity when a flattened photo was available. */
  artScore?: number;
  /** Set-symbol crop vs catalog symbol similarity. */
  symbolScore?: number;
  numberMatch: boolean;
  totalMatch: boolean;
  setMatch: boolean;
  nameMatch: boolean;
  symbolMatch: boolean;
  /** Specific catalog printing when expanded beyond the card. */
  printing?: MatchPrinting;
}

export type MatchConfidence = 'high' | 'medium' | 'low';

export function normalizeCardName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
}

/** 1 when the names are the same, lower as the edit distance grows. */
export function nameSimilarity(a: string, b: string): number {
  const x = normalizeCardName(a);
  const y = normalizeCardName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const shorter = Math.min(x.length, y.length);
  const longer = Math.max(x.length, y.length);
  // Typed/OCR prefixes ("pika" → Pikachu). Require a true prefix/suffix — not a mid-string
  // accident like "weedle" inside "sewaddle".
  if (shorter >= 3 && shorter / longer >= 0.45) {
    if (x.startsWith(y) || y.startsWith(x) || x.endsWith(y) || y.endsWith(x)) {
      return Math.min(0.94, 0.7 + shorter / longer / 2);
    }
  }
  const dist = levenshtein(x, y);
  return Math.max(0, 1 - dist / Math.max(x.length, y.length));
}

export function localIdParts(localId: string): { prefix: string; number: number } | null {
  const match = localId.trim().match(/^([A-Za-z]*)\s*0*(\d+)$/);
  if (!match) return null;
  return { prefix: (match[1] ?? '').toUpperCase(), number: Number(match[2]) };
}

export function verifyChipsOf(match: RankedMatch, collectionIndexMatch = false): VerifyChips {
  return {
    name: match.nameMatch,
    number: match.numberMatch,
    set: match.setMatch,
    symbol: match.symbolMatch,
    collectionIndex: collectionIndexMatch,
  };
}

/** Count distinct identity signals that agree on this candidate. */
export function signalCount(match: RankedMatch, collectionIndexMatch = false): number {
  let n = 0;
  if (match.nameMatch || match.nameScore >= 0.72) n++;
  if (match.numberMatch) n++;
  if (match.totalMatch) n++;
  if (match.setMatch) n++;
  if (match.symbolMatch || (match.symbolScore ?? 0) >= 0.62) n++;
  if ((match.artScore ?? 0) >= 0.6) n++;
  if (collectionIndexMatch) n++;
  return n;
}

/** Fields disagree or confidence is weak — UI must show a picker, never silent guess. */
export function needsPrintingPicker(matches: RankedMatch[], confidence: MatchConfidence): boolean {
  if (matches.length === 0) return false;
  if (confidence === 'low') return true;
  if (matches.length > 1) {
    const top = matches[0];
    const second = matches[1];
    if (second && top.score - second.score < 0.08) return true;
    // Same card, different printings → always ask which printing.
    const printings = new Set(matches.filter((m) => m.card.cardId === top.card.cardId).map((m) => m.printing?.slotKey ?? m.card.cardId));
    if (printings.size > 1) return true;
  }
  const chips = verifyChipsOf(matches[0]);
  if (!chips.name || !chips.number || !chips.set) return true;
  return false;
}

export function rankMatches(parsed: ParsedCardText, cards: MatchCard[]): { matches: RankedMatch[]; confidence: MatchConfidence } {
  const ranked: RankedMatch[] = [];
  const codeIds = parsed.setCode ? new Set(setIdsForCode(parsed.setCode)) : null;
  const celebration = parsed.collectionIndex != null ? celebrationBindingFromIndex(parsed.collectionIndex) : null;

  for (const card of cards) {
    const id = localIdParts(card.localId);
    if (!id) continue;
    // hasHardFraction undefined (confirm fields / tests) still counts as a real fraction.
    const hasFraction = parsed.number != null && parsed.total != null && parsed.hasHardFraction !== false;
    const numberMatch =
      parsed.number != null &&
      id.number === parsed.number &&
      prefixOk(parsed.prefix, id.prefix) &&
      (hasFraction || parsed.isPromo || parsed.setCode !== '');
    const totalMatch = parsed.total != null && (card.official === parsed.total || card.total === parsed.total);
    let setMatch = setMatchesCard(parsed, card, codeIds, totalMatch);
    const nameScore = parsed.name ? bestNameScore(parsed.name, card.name) : 0;
    const nameMatch = nameScore >= 0.72;
    const collectionHit = !!(
      celebration &&
      (card.cardId === celebration.cardId ||
        (card.setId === celebration.setId && id.number === celebration.originalNumber))
    );
    if (collectionHit) setMatch = true;

    // A full printed fraction is a strong signal but not exclusive when the name is clear.
    if (hasFraction && !numberMatch && !(parsed.name && nameScore >= 0.72) && !collectionHit) continue;
    if (parsed.total != null && !totalMatch && !(parsed.name && nameScore >= 0.72) && !setMatch && !collectionHit) continue;
    if (parsed.number == null && parsed.total == null && !parsed.setCode && !celebration && nameScore < 0.55) continue;
    if (parsed.number == null && parsed.total == null && !parsed.setCode && !parsed.name && !celebration) continue;

    // Name-first scoring: a clear name must outrank number/total-only hits for other Pokémon.
    let score = nameScore * 0.5;
    if (numberMatch) score += 0.2;
    if (totalMatch) score += 0.12;
    if (setMatch) score += 0.14;
    if (collectionHit) score += 0.2;
    if (parsed.isPromo && card.isPromoSet) score += 0.08;
    if (parsed.isPromo && !card.isPromoSet) score -= 0.05;
    if (nameScore >= 0.85) score += 0.08;
    if (nameScore >= 0.92) score += 0.05;
    if (parsed.prefix && id.prefix === parsed.prefix) score += 0.04;
    if (!parsed.prefix && id.prefix && !parsed.isPromo) score -= 0.04;
    // Conflicting name + matching number: keep as a low candidate, never the winner.
    if (numberMatch && totalMatch && parsed.name && nameScore < 0.45 && nameScore > 0) score -= 0.28;
    if (numberMatch && parsed.name && nameScore < 0.35) score -= 0.12;
    // Penalize set-code mismatches so same-number cards across sets separate cleanly.
    if (codeIds && codeIds.size && !codeIds.has(card.setId) && !collectionHit) score -= 0.12;

    const row: RankedMatch = {
      card,
      score: round(Math.max(0, Math.min(1, score))),
      nameScore: round(nameScore),
      numberMatch: !!numberMatch,
      totalMatch,
      setMatch,
      nameMatch,
      symbolMatch: false,
    };

    // Require at least two agreeing signals when we have multiple fields, else keep as low-confidence closest.
    const signals = signalCount(row, collectionHit);
    if (signals < 2 && (hasFraction || parsed.name || celebration)) {
      // Keep for "closest matches" but cap score so it cannot look confident alone.
      row.score = round(Math.min(row.score, 0.42));
    }

    ranked.push(row);
  }
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      b.nameScore - a.nameScore ||
      (b.numberMatch === a.numberMatch ? 0 : b.numberMatch ? 1 : -1) ||
      a.card.setName.localeCompare(b.card.setName),
  );

  // When a clear name hit exists, drop unrelated number/total-only Pokémon (Weedle vs Snivy #001).
  const nameHits = ranked.filter((m) => m.nameScore >= 0.72);
  const filtered =
    nameHits.length > 0
      ? ranked.filter(
          (m) => m.nameScore >= 0.72 || nameHits.some((h) => h.card.name === m.card.name),
        )
      : ranked;

  const matches = (filtered.length ? filtered : ranked).slice(0, 8);
  return { matches, confidence: confidenceOf(matches, parsed) };
}

function setMatchesCard(
  parsed: ParsedCardText,
  card: MatchCard,
  codeIds: Set<string> | null,
  totalMatch: boolean,
): boolean {
  if (codeIds && codeIds.size && codeIds.has(card.setId)) return true;
  if (parsed.setCode && card.abbreviation && card.abbreviation.toUpperCase() === parsed.setCode.toUpperCase()) return true;
  if (parsed.isPromo && card.isPromoSet && parsed.number != null) {
    const id = localIdParts(card.localId);
    if (id && id.number === parsed.number) return true;
  }
  // Total alone is unique-ish — treat as a set match when no conflicting set code.
  if (totalMatch && (!codeIds || !codeIds.size)) return true;
  return false;
}

/**
 * Low-confidence reads must never be added on their own, and neither should a
 * confident one — the confirm step is always required.
 */
export function canAutoAdd(confidence?: MatchConfidence): false {
  void confidence;
  return false;
}

export function preferredVariant<T extends { variantKey: string }>(slots: T[]): T | undefined {
  return slots.find((s) => s.variantKey === 'normal') ?? slots.find((s) => !s.variantKey.startsWith('reverse')) ?? slots[0];
}

/** OCR often sticks a scrap onto the name ("Pikachu uO", "JE Charizard"). Try the cleaned forms. */
function bestNameScore(read: string, cardName: string): number {
  let best = 0;
  for (const variant of nameVariants(read)) best = Math.max(best, nameSimilarity(variant, cardName));
  return best;
}

function nameVariants(name: string): string[] {
  const parts = name.split(/\s+/).filter(Boolean);
  const variants = [name];
  const tail = parts[parts.length - 1];
  if (parts.length > 1 && tail && tail.length <= 2 && !/^(ex|v|gx)$/i.test(tail)) variants.push(parts.slice(0, -1).join(' '));
  const head = parts[0];
  if (parts.length > 1 && head && head.length <= 2 && !/^(ex|v|gx|mr|ms)$/i.test(head)) variants.push(parts.slice(1).join(' '));
  if (variants.length === 3) variants.push(parts.slice(1, -1).join(' '));
  return variants.filter((variant) => variant.length >= 3);
}

function prefixOk(parsed: string, card: string): boolean {
  if (!parsed) return true;
  return parsed === card;
}

function confidenceOf(matches: RankedMatch[], parsed?: ParsedCardText): MatchConfidence {
  const top = matches[0];
  if (!top) return 'low';
  const second = matches[1]?.score ?? 0;
  const gap = top.score - second;
  const collectionHit = !!(
    parsed?.collectionIndex != null &&
    celebrationIndexFromLocalId(top.card.localId) === parsed.collectionIndex
  );
  const signals = signalCount(top, collectionHit);
  if (signals < 2) return 'low';
  if (top.numberMatch && top.setMatch && top.nameMatch && gap >= 0.06) return 'high';
  if (top.numberMatch && top.totalMatch) {
    if (top.nameScore >= 0.8 && gap >= 0.06) return 'high';
    if (top.nameScore >= 0.45 || collectionHit) return 'medium';
    return 'low';
  }
  if (collectionHit && (top.nameMatch || top.numberMatch) && gap >= 0.04) return 'medium';
  if (top.setMatch && top.nameMatch && gap >= 0.05) return 'medium';
  if (top.nameScore >= 0.85 && gap >= 0.05 && signals >= 2) return 'medium';
  return 'low';
}

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}

function levenshtein(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const prev = new Array<number>(cols);
  const cur = new Array<number>(cols);
  for (let j = 0; j < cols; j++) prev[j] = j;
  for (let i = 1; i < rows; i++) {
    cur[0] = i;
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j < cols; j++) prev[j] = cur[j];
  }
  return prev[cols - 1];
}
