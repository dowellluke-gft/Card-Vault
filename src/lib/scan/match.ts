// Rank catalog cards against a parsed photo. Number + printed set size narrow the
// sets; the name breaks ties. Nothing here adds a card — every confidence still
// has to be confirmed.

import type { ParsedCardText } from './parseOcr';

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
}

export interface RankedMatch {
  card: MatchCard;
  /** 0–1, higher is better. */
  score: number;
  nameScore: number;
  /** Optional perceptual-art similarity when a flattened photo was available. */
  artScore?: number;
  numberMatch: boolean;
  totalMatch: boolean;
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
  // A clipped OCR name ("Pikachu e", "ikachy") or a typed prefix ("pika") can sit inside the real name.
  if ((x.includes(y) || y.includes(x)) && shorter / longer >= 0.45 && shorter >= 3) return Math.min(0.94, 0.7 + shorter / longer / 2);
  const dist = levenshtein(x, y);
  return Math.max(0, 1 - dist / Math.max(x.length, y.length));
}

export function localIdParts(localId: string): { prefix: string; number: number } | null {
  const match = localId.trim().match(/^([A-Za-z]*)\s*0*(\d+)$/);
  if (!match) return null;
  return { prefix: (match[1] ?? '').toUpperCase(), number: Number(match[2]) };
}

export function rankMatches(parsed: ParsedCardText, cards: MatchCard[]): { matches: RankedMatch[]; confidence: MatchConfidence } {
  const ranked: RankedMatch[] = [];
  for (const card of cards) {
    const id = localIdParts(card.localId);
    if (!id) continue;
    const hasFraction = parsed.number != null && parsed.total != null;
    const numberMatch = hasFraction && id.number === parsed.number && prefixOk(parsed.prefix, id.prefix);
    // Lone OCR numbers are soft hints only — glare often invents digits, so never hard-filter on them.
    const softNumber = parsed.number != null && id.number === parsed.number && prefixOk(parsed.prefix, id.prefix);
    const totalMatch = parsed.total != null && (card.official === parsed.total || card.total === parsed.total);
    // A full printed fraction is a strong signal but not exclusive when the name is clear
    // (holo glare commonly corrupts the slash total). Prefer matching rows, still keep name hits.
    if (hasFraction && !numberMatch && !(parsed.name && bestNameScore(parsed.name, card.name) >= 0.85)) continue;
    if (parsed.total != null && !totalMatch && !(parsed.name && bestNameScore(parsed.name, card.name) >= 0.85)) continue;
    const nameScore = parsed.name ? bestNameScore(parsed.name, card.name) : 0;
    if (parsed.number == null && parsed.total == null && nameScore < 0.55) continue;
    if (parsed.number == null && parsed.total == null && !parsed.name) continue;

    let score = nameScore * 0.5;
    if (numberMatch) score += 0.3;
    else if (softNumber && !hasFraction) score += 0.1;
    if (totalMatch) score += 0.18;
    if (nameScore >= 0.85) score += 0.08;
    if (parsed.prefix && id.prefix === parsed.prefix) score += 0.05;
    if (!parsed.prefix && id.prefix) score -= 0.05;
    if (nameScore >= 0.92) score += 0.05;
    ranked.push({
      card,
      score: round(Math.max(0, Math.min(1, score))),
      nameScore: round(nameScore),
      numberMatch,
      totalMatch,
    });
  }
  ranked.sort((a, b) => b.score - a.score || b.nameScore - a.nameScore || a.card.setName.localeCompare(b.card.setName));
  const matches = ranked.slice(0, 5);
  return { matches, confidence: confidenceOf(matches) };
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

function confidenceOf(matches: RankedMatch[]): MatchConfidence {
  const top = matches[0];
  if (!top) return 'low';
  const second = matches[1]?.score ?? 0;
  const gap = top.score - second;
  if (top.numberMatch && top.totalMatch) {
    if (top.nameScore >= 0.8 && gap >= 0.06) return 'high';
    if (top.nameScore >= 0.45 || matches.length === 1) return 'medium';
    return 'low';
  }
  // Name-only / partial OCR: useful for the typeahead path, never auto-add.
  if (top.nameScore >= 0.85 && gap >= 0.05) return 'medium';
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
