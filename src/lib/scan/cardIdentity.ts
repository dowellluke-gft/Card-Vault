// Structured Pokémon TCG identity parsed from OCR / scan bands.
// Rules: docs/pokemon-card-identification-rules.md (agent store) + unit tests.

import {
  celebrationBindingFromIndex,
  isCelebrationCollectionFraction,
} from './celebrationIndex';
import { nameSimilarity, type MatchCard, type RankedMatch } from './match';
import {
  findCelebrationIndex,
  findPromoNumber,
  findSetMeta,
  fixOcrDigits,
  isPlausibleCardName,
  isPlausibleFraction,
  parseCardOcr,
  parseName,
  type ParsedCardText,
} from './parseOcr';
import { isKnownSetCode, isPromoSetCode } from './setCodes';

export type NameSuffix = 'ex' | 'V' | 'VMAX' | 'VSTAR' | 'GX' | 'Radiant' | 'Tera' | 'Prime' | 'LEGEND' | 'Delta';

export type StampKind =
  | 'prerelease'
  | 'staff'
  | 'league'
  | 'pokemon-center'
  | 'build-and-battle'
  | '30th-celebration'
  | 'cosmos'
  | 'other';

export type EditionMark = 'shadowless' | '1st' | 'unlimited' | null;

export interface FieldConfidence {
  name: number;
  number: number;
  total: number;
  setCode: number;
  regulationMark: number;
  collectionIndex: number;
  stamps: number;
  edition: number;
  jumbo: number;
}

export interface CardIdentity {
  name: string | null;
  /** Owner prefix kept on the name (Team Rocket's, N's, Marnie's…). */
  ownerPrefix: string | null;
  suffixes: NameSuffix[];
  number: number | null;
  total: number | null;
  prefix: string;
  isSecretRare: boolean;
  isPromo: boolean;
  setCode: string;
  language: string;
  regulationMark: string;
  collectionIndex: number | null;
  stamps: StampKind[];
  edition: EditionMark;
  jumbo: boolean;
  rarityHint: string | null;
  holoHint: 'holo' | 'reverse' | 'pattern' | null;
  /** Underlying OCR parse used for catalog lookup. */
  parsed: ParsedCardText;
  confidence: FieldConfidence;
  /** Overall 0–1 identity confidence. */
  score: number;
}

const OWNER_PREFIX =
  /^(team\s+rocket'?s|rocket'?s|n'?s|marnie'?s|iono'?s|irida'?s|adaman'?s|boss'?s|professor'?s|brock'?s|misty'?s|erika'?s|lt\.?\s*surge'?s|giovanni'?s|steven'?s|cynthia'?s|hop'?s|bede'?s|mallow'?s|lillie'?s|rosa'?s|hilda'?s|dawn'?s|iris'?s)\s+/i;

const SUFFIX_PATTERNS: { re: RegExp; kind: NameSuffix }[] = [
  { re: /\bvmax\b/i, kind: 'VMAX' },
  { re: /\bvstar\b/i, kind: 'VSTAR' },
  { re: /\bgx\b/i, kind: 'GX' },
  { re: /\bex\b/i, kind: 'ex' },
  { re: /\bradiant\b/i, kind: 'Radiant' },
  { re: /\btera\b/i, kind: 'Tera' },
  { re: /\bprime\b/i, kind: 'Prime' },
  { re: /\blegend\b/i, kind: 'LEGEND' },
  { re: /\bdelta\b/i, kind: 'Delta' },
  { re: /(?:^|\s)v(?:\s|$)/i, kind: 'V' },
];

const STAMP_PATTERNS: { re: RegExp; kind: StampKind }[] = [
  { re: /prerelease|pre[-\s]?release/i, kind: 'prerelease' },
  { re: /\bstaff\b/i, kind: 'staff' },
  { re: /\bleague\b/i, kind: 'league' },
  { re: /pok[eé]mon\s*center|poke\s*center/i, kind: 'pokemon-center' },
  { re: /build\s*(?:&|and)\s*battle/i, kind: 'build-and-battle' },
  { re: /30th|celebration/i, kind: '30th-celebration' },
  { re: /cosmos\s*holo/i, kind: 'cosmos' },
];

const REGULATION = /^[D-J]$/;

/** Parse OCR band text into a validated card identity. */
export function identifyFromOcr(input: {
  numberText?: string;
  nameText?: string;
  fullText?: string;
}): CardIdentity {
  const numberText = input.numberText ?? '';
  const nameText = input.nameText ?? '';
  const fullText = input.fullText ?? '';
  const combined = [numberText, nameText, fullText].filter(Boolean).join('\n');

  const parsed = parseCardOcr({ numberText, nameText, fullText });
  const collectionIndex =
    parsed.collectionIndex ?? findCelebrationIndex(numberText) ?? findCelebrationIndex(fullText);

  const rawName = parseName(nameText) ?? parsed.name;
  const { name, ownerPrefix, suffixes } = splitName(rawName);
  const stamps = detectStamps(combined, collectionIndex);
  const edition = detectEdition(combined);
  const jumbo = /jumbo|oversize|oversized/i.test(combined);
  const language = detectLanguage(combined, parsed.setCode);
  const meta = findSetMeta(numberText || fullText);

  const setCode = parsed.setCode || meta.setCode || '';
  const regulationMark =
    parsed.regulationMark && REGULATION.test(parsed.regulationMark) ? parsed.regulationMark : '';

  const isSecretRare =
    parsed.number != null && parsed.total != null && parsed.number > parsed.total && !parsed.prefix;
  const isPromo = parsed.isPromo || (!!setCode && isPromoSetCode(setCode) && parsed.total == null);

  const confidence = scoreFields({
    name,
    number: parsed.number,
    total: parsed.total,
    prefix: parsed.prefix,
    setCode,
    regulationMark,
    collectionIndex,
    stamps,
    edition,
    jumbo,
    hasHardFraction: !!parsed.hasHardFraction,
    rawNameText: nameText,
  });

  return {
    name,
    ownerPrefix,
    suffixes,
    number: parsed.number,
    total: parsed.total,
    prefix: parsed.prefix,
    isSecretRare,
    isPromo,
    setCode,
    language,
    regulationMark,
    collectionIndex,
    stamps,
    edition,
    jumbo,
    rarityHint: null,
    holoHint: null,
    parsed: {
      ...parsed,
      name: name ?? parsed.name,
      collectionIndex,
      setCode: setCode || parsed.setCode,
      regulationMark: regulationMark || parsed.regulationMark,
    },
    confidence,
    score: overallScore(confidence),
  };
}

/** Validate identity fields against catalog rules; returns reasons for soft rejects. */
export function validateIdentity(id: CardIdentity): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  if (id.number != null && id.total != null) {
    if (isCelebrationCollectionFraction(id.number, id.total)) {
      issues.push('celebration-index-used-as-number');
    } else if (!isPlausibleFraction(id.number, id.total, id.prefix) && !id.isSecretRare) {
      issues.push('implausible-fraction');
    }
  }
  if (id.setCode && !isKnownSetCode(id.setCode) && !isPromoSetCode(id.setCode)) {
    issues.push('unknown-set-code');
  }
  if (id.regulationMark && !REGULATION.test(id.regulationMark)) {
    issues.push('bad-regulation-mark');
  }
  if (id.name && !isPlausibleCardName(id.name) && id.confidence.name < 0.5) {
    issues.push('implausible-name');
  }
  if (id.collectionIndex != null && (id.collectionIndex < 1 || id.collectionIndex > 30)) {
    issues.push('bad-collection-index');
  }
  return { ok: issues.length === 0, issues };
}

/**
 * Count agreeing identification signals between a parse and a ranked candidate.
 * Signals: name, number/total, set, symbol, art, collection index.
 */
export function agreementSignals(
  id: CardIdentity,
  match: RankedMatch,
): { count: number; labels: string[] } {
  const labels: string[] = [];
  if (match.nameMatch || match.nameScore >= 0.72) labels.push('name');
  if (match.numberMatch) labels.push('number');
  if (match.totalMatch) labels.push('total');
  if (match.setMatch) labels.push('set');
  if (match.symbolMatch || (match.symbolScore ?? 0) >= 0.62) labels.push('symbol');
  if ((match.artScore ?? 0) >= 0.6) labels.push('art');
  if (id.collectionIndex != null) {
    const binding = celebrationBindingFromIndex(id.collectionIndex);
    if (binding && (match.card.cardId === binding.cardId || match.card.localId === binding.localId)) {
      labels.push('collection');
    }
  }
  // number+total together count as one strong "number" family if both present — already separate.
  return { count: labels.length, labels };
}

/** True when name evidence clearly disagrees with the candidate (wrong card). */
export function nameConflictsWithCandidate(id: CardIdentity, card: MatchCard): boolean {
  if (!id.name || id.confidence.name < 0.55) return false;
  const score = nameSimilarity(id.name, card.name);
  return score < 0.45;
}

/** Filter / annotate matches using identity agreement rules. */
export function applyIdentityToMatches(
  id: CardIdentity,
  matches: RankedMatch[],
): { matches: RankedMatch[]; confident: boolean; reason: string } {
  const validated = validateIdentity(id);
  let pool = matches.filter((m) => !nameConflictsWithCandidate(id, m.card));

  // Boost celebration-index hits toward the mapped binder entry.
  if (id.collectionIndex != null) {
    const binding = celebrationBindingFromIndex(id.collectionIndex);
    if (binding) {
      pool = pool
        .map((m) => {
          const hit =
            m.card.cardId === binding.cardId ||
            (m.card.setId === binding.setId && m.card.localId === binding.localId);
          return hit ? { ...m, score: Math.min(1, m.score + 0.18), setMatch: true } : m;
        })
        .sort((a, b) => b.score - a.score);
    }
  }

  const withSignals = pool.map((m) => ({ m, signals: agreementSignals(id, m) }));
  const dual = withSignals.filter((row) => row.signals.count >= 2);
  const use = dual.length ? dual : withSignals.filter((row) => row.signals.count >= 1);

  if (!use.length) {
    return {
      matches: [],
      confident: false,
      reason: validated.ok ? 'no-agreeing-signals' : `identity-issues:${validated.issues.join(',')}`,
    };
  }

  const top = use[0];
  const confident =
    top.signals.count >= 2 &&
    top.m.score >= 0.45 &&
    !nameConflictsWithCandidate(id, top.m.card) &&
    (id.confidence.name >= 0.4 || id.confidence.number >= 0.6 || id.confidence.collectionIndex >= 0.7);

  return {
    matches: use.map((row) => row.m),
    confident,
    reason: confident ? 'ok' : 'low-agreement',
  };
}

function splitName(raw: string | null): {
  name: string | null;
  ownerPrefix: string | null;
  suffixes: NameSuffix[];
} {
  if (!raw) return { name: null, ownerPrefix: null, suffixes: [] };
  let line = raw.trim();
  let ownerPrefix: string | null = null;
  const owner = line.match(OWNER_PREFIX);
  if (owner) {
    ownerPrefix = owner[1].replace(/\s+/g, ' ').trim();
    // Keep prefix on the display name.
  }
  const suffixes: NameSuffix[] = [];
  for (const { re, kind } of SUFFIX_PATTERNS) {
    if (re.test(line) && !suffixes.includes(kind)) suffixes.push(kind);
  }
  if (!isPlausibleCardName(line) && suffixes.length === 0) {
    return { name: null, ownerPrefix, suffixes };
  }
  return { name: line, ownerPrefix, suffixes };
}

function detectStamps(text: string, collectionIndex: number | null): StampKind[] {
  const found = new Set<StampKind>();
  for (const { re, kind } of STAMP_PATTERNS) {
    if (re.test(text)) found.add(kind);
  }
  if (collectionIndex != null) found.add('30th-celebration');
  return [...found];
}

function detectEdition(text: string): EditionMark {
  if (/1st\s*edition|first\s*edition/i.test(text)) return '1st';
  if (/shadowless/i.test(text)) return 'shadowless';
  if (/unlimited/i.test(text)) return 'unlimited';
  return null;
}

function detectLanguage(text: string, setCode: string): string {
  const upper = text.toUpperCase();
  const m = upper.match(/\b(EN|FR|DE|IT|ES|PT)\b/);
  if (m) return m[1];
  if (setCode) return 'EN';
  return '';
}

function scoreFields(input: {
  name: string | null;
  number: number | null;
  total: number | null;
  prefix: string;
  setCode: string;
  regulationMark: string;
  collectionIndex: number | null;
  stamps: StampKind[];
  edition: EditionMark;
  jumbo: boolean;
  hasHardFraction: boolean;
  rawNameText: string;
}): FieldConfidence {
  const name = input.name
    ? isPlausibleCardName(input.name)
      ? 0.85
      : 0.4
    : input.rawNameText.trim()
      ? 0.15
      : 0;
  const number = input.number == null ? 0 : input.hasHardFraction ? 0.9 : input.prefix ? 0.7 : 0.35;
  const total = input.total == null ? 0 : input.hasHardFraction ? 0.85 : 0.3;
  const setCode = input.setCode && isKnownSetCode(input.setCode) ? 0.9 : input.setCode ? 0.3 : 0;
  const regulationMark = input.regulationMark && REGULATION.test(input.regulationMark) ? 0.85 : 0;
  const collectionIndex = input.collectionIndex != null ? 0.9 : 0;
  const stamps = input.stamps.length ? Math.min(0.8, 0.4 + input.stamps.length * 0.15) : 0;
  const edition = input.edition ? 0.7 : 0;
  const jumbo = input.jumbo ? 0.7 : 0;
  return { name, number, total, setCode, regulationMark, collectionIndex, stamps, edition, jumbo };
}

function overallScore(c: FieldConfidence): number {
  const weights: (keyof FieldConfidence)[] = [
    'name',
    'number',
    'total',
    'setCode',
    'regulationMark',
    'collectionIndex',
  ];
  let sum = 0;
  let w = 0;
  for (const key of weights) {
    if (c[key] > 0) {
      sum += c[key];
      w += 1;
    }
  }
  return w ? Math.round((sum / w) * 1000) / 1000 : 0;
}

/** Exported for tests — promo / fraction helpers re-used with identity rules. */
export function identityPromoFromText(text: string) {
  return findPromoNumber(text);
}

export function identityFixesDigits(raw: string) {
  return fixOcrDigits(raw);
}
