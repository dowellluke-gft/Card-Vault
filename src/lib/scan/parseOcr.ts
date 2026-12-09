// Turn raw OCR text from a card photo into a collector number, set size, name,
// set code, and regulation mark. Layout cue: name top-left; number / set meta bottom-left.

import {
  celebrationBindingFromIndex,
  isCelebrationCollectionFraction,
} from './celebrationIndex';
import { snapToCatalogName } from './nameDictionary';
import { isKnownSetCode, isPromoSetCode, SET_CODE_TO_ID } from './setCodes';

export interface ParsedCardText {
  /** Numeric collector number, leading zeros removed. Null when none found. */
  number: number | null;
  /** Letters glued to the number itself (TG11, GG14). Empty when plain. */
  prefix: string;
  /** Printed set size after the slash (official count). Null for promos. */
  total: number | null;
  name: string | null;
  /** Printed set code near the number (SVI, PAL, MEP, SVP…). */
  setCode: string;
  /** Regulation mark letter near the number (D–I…). */
  regulationMark: string;
  /** True when the read looks like a promo (SVP 044 / SWSH123) with no /total. */
  isPromo: boolean;
  /**
   * 30th Celebration Pikachu collection stamp (NN/30). Never used as card number/total.
   * Maps onto binder entry 30th-(022+NN) via celebrationIndex helpers.
   */
  collectionIndex: number | null;
  /** True when the name was snapped from garbage OCR via the catalog dictionary. */
  nameSnapped?: boolean;
  /** True when number/total came from a real NNN/TTT fraction, not a soft lone digit. */
  hasHardFraction?: boolean;
  rawNumber: string;
  rawName: string;
}

const DIGIT_FIX: Record<string, string> = {
  O: '0',
  o: '0',
  Q: '0',
  D: '0',
  I: '1',
  l: '1',
  '|': '1',
  i: '1',
  Z: '2',
  z: '2',
  S: '5',
  s: '5',
  G: '6',
  B: '8',
};

/** Prefixes OCR often invents from nearby words ("No.", "HP"). */
const IGNORE_PREFIX = new Set(['NO', 'HP', 'LV', 'N', 'ILLUS', 'ILL', 'EN', 'PT', 'DE', 'FR', 'IT', 'ES', 'JP']);

/**
 * Real collector-number letter prefixes (TG11, GG14, …). Longer OCR soup like
 * REAT11 is rejected unless it matches one of these (or a short 1–2 letter code).
 */
const KNOWN_NUMBER_PREFIX = new Set([
  'TG',
  'GG',
  'SV',
  'SM',
  'XY',
  'BW',
  'RC',
  'SH',
  'DP',
  'EX',
  'PL',
  'PR',
  'BS',
  'TR',
  'SI',
  'HF',
  'SW',
  'PK',
  'AR',
  'ASR',
  'SIR',
  'SWSH',
  'SVP',
  'SMP',
  'XYP',
  'BWP',
  'MEP',
]);

const FRACTION_SOURCE =
  '([A-Za-z]{0,4})?\\s*([0-9OoQDILl|iZzSsGB]{1,3})\\s*[\\/\\\\|]\\s*([A-Za-z]{0,4})?\\s*([0-9OoQDILl|iZzSsGB]{2,3})';

function fractionPattern() {
  return new RegExp(FRACTION_SOURCE, 'g');
}

const STAGE =
  /^(?:basic|stage\s*[12]|stage1|stage2|item|supporter|stadium|tool|special\s+energy|pok[eé]mon tool)\b[\s.:-]*/i;

/** Promo formats: SVP 044, SVP044, SWSH123, MEP EN 093. */
const PROMO_PATTERN =
  /\b(SVP|SWSH|SMP|XYP|BWP|MEP|DPP|HGSS|SM|XY|BW|DP)\s*(?:EN|PT|DE|FR|IT|ES)?\s*([0-9OoQDILl|iZzSsGB]{2,4})\b/gi;

export function fixOcrDigits(raw: string): string {
  return raw.replace(/[OoQDILl|iZzSsGB]/g, (ch) => DIGIT_FIX[ch] ?? ch);
}

export function parseCardOcr(input: { numberText?: string; nameText?: string; fullText?: string }): ParsedCardText {
  const numberText = input.numberText ?? '';
  const nameText = input.nameText ?? '';
  const fullText = input.fullText ?? '';
  const band = numberText || fullText;

  const collectionIndex =
    findCelebrationIndex(numberText) ?? findCelebrationIndex(fullText) ?? null;
  const fraction = findFraction(numberText) ?? findFraction(fullText);
  const promo = fraction ? null : findPromoNumber(numberText) ?? findPromoNumber(fullText);
  // Lone digits are too easy to invent from logos/stamps (e.g. a lone "30") — never
  // promote them to a hard collector number (see softLoneNumber for diagnostics).
  const meta = findSetMeta(band) ?? findSetMeta(fullText);
  const rawParsedName = parseName(nameText) ?? parseName(stripKnownNumbers(fullText));
  const snapped = resolveCatalogName(nameText, rawParsedName);

  let setCode = meta.setCode || promo?.setCode || '';
  // Collection stamp implies the 30th Celebration binder even without a readable set code.
  if (!setCode && collectionIndex != null) setCode = '30C';
  const isPromo = !!(promo || (setCode && isPromoSetCode(setCode) && !fraction));

  // Never promote NN/30 into number/total. Lookup uses collectionIndex → binder mapping.
  const number = fraction?.number ?? promo?.number ?? null;
  const total = fraction?.total ?? null;
  const prefix = fraction?.prefix ?? (promo ? '' : '');
  let name = snapped.name;
  const binding = collectionIndex != null ? celebrationBindingFromIndex(collectionIndex) : null;
  // Celebration stamp identifies the Pikachu collection entry — prefer that name when OCR is junk.
  if (binding) {
    const looksLikePika = !!name && /pika/i.test(name);
    if (!name || (!snapped.snapped && !looksLikePika)) name = binding.name;
  }

  return {
    number,
    prefix,
    total,
    name,
    setCode,
    regulationMark: meta.regulationMark,
    isPromo,
    collectionIndex,
    nameSnapped: snapped.snapped,
    hasHardFraction: !!fraction,
    rawNumber: band.trim(),
    rawName: nameText.trim(),
  };
}

/** Snap OCR name text to a catalog Pokémon/card name when possible. */
export function resolveCatalogName(
  rawNameText: string,
  parsedName: string | null,
): { name: string | null; snapped: boolean } {
  // Prefer the cleaned parse line, then raw OCR — do not join them (that invents
  // duplicate-token phrases that snap to a shorter catalog name).
  const snap =
    (parsedName ? snapToCatalogName(parsedName) : null) ??
    (rawNameText.trim() ? snapToCatalogName(rawNameText) : null);
  if (snap && snap.score >= 0.62) {
    // Keep a longer plausible parse when it only adds a known suffix to the snap.
    if (
      parsedName &&
      isPlausibleCardName(parsedName) &&
      parsedName.length > snap.name.length &&
      parsedName.toLowerCase().startsWith(snap.name.toLowerCase())
    ) {
      return { name: parsedName, snapped: false };
    }
    return { name: snap.name, snapped: !parsedName || snap.name.toLowerCase() !== parsedName.toLowerCase() };
  }
  if (parsedName && isPlausibleCardName(parsedName)) return { name: parsedName, snapped: false };
  // Garbage OCR with no confident snap — leave blank so ranking falls back to art.
  return { name: null, snapped: false };
}

/** Soft lone-number hint for diagnostics / tests; not used as a hard match signal. */
export function softLoneNumber(text: string): number | null {
  return findLoneNumber(text)?.number ?? null;
}

/**
 * Prefer the stronger of two OCR parses (processed crop vs original photo).
 * Hard NNN/TTT fractions beat stamps; catalog-snapped names beat junk.
 */
export function mergeParsedReads(a: ParsedCardText, b: ParsedCardText): ParsedCardText {
  const pickNumber = preferNumber(a, b);
  const pickName = preferName(a, b);
  const collectionIndex = a.collectionIndex ?? b.collectionIndex ?? null;
  const setCode = a.setCode || b.setCode || (collectionIndex != null ? '30C' : '');
  return {
    number: pickNumber.number,
    prefix: pickNumber.prefix,
    total: pickNumber.total,
    name: pickName.name,
    setCode,
    regulationMark: a.regulationMark || b.regulationMark,
    isPromo: a.isPromo || b.isPromo,
    collectionIndex,
    nameSnapped: pickName.nameSnapped,
    hasHardFraction: !!(a.hasHardFraction || b.hasHardFraction) && pickNumber.total != null,
    rawNumber: [a.rawNumber, b.rawNumber].filter(Boolean).join('\n'),
    rawName: [a.rawName, b.rawName].filter(Boolean).join('\n'),
  };
}

function preferNumber(a: ParsedCardText, b: ParsedCardText): Pick<ParsedCardText, 'number' | 'prefix' | 'total'> {
  const score = (p: ParsedCardText) => {
    let s = 0;
    if (p.hasHardFraction && p.number != null && p.total != null) {
      s += 10;
      if (p.total >= 60) s += 3;
      if (p.total === 128) s += 2; // 30th Celebration set total
      if (p.number !== p.total) s += 1;
    } else if (p.number != null) s += 2;
    if (p.prefix) s += 1;
    return s;
  };
  return score(b) > score(a)
    ? { number: b.number, prefix: b.prefix, total: b.total }
    : { number: a.number, prefix: a.prefix, total: a.total };
}

function preferName(a: ParsedCardText, b: ParsedCardText): Pick<ParsedCardText, 'name' | 'nameSnapped'> {
  const score = (p: ParsedCardText) => {
    if (!p.name) return 0;
    let s = p.name.length >= 4 ? 4 : 2;
    if (p.nameSnapped) s += 3;
    if (/pika/i.test(p.name)) s += 1;
    return s;
  };
  return score(b) > score(a)
    ? { name: b.name, nameSnapped: b.nameSnapped }
    : { name: a.name, nameSnapped: a.nameSnapped };
}

/** How complete an OCR parse is — used to keep ranked candidates even when confidence is low. */
export function parseStrength(parsed: ParsedCardText): number {
  let s = 0;
  if (parsed.hasHardFraction && parsed.number != null && parsed.total != null) s += 8;
  else if (parsed.number != null) s += 2;
  if (parsed.name) s += parsed.nameSnapped ? 5 : 3;
  if (parsed.collectionIndex != null) s += 4;
  if (parsed.setCode) s += 2;
  if (parsed.isPromo) s += 2;
  return s;
}

/** Rebuild a parse from the confirm-step fields (number, set total, name). */
export function parsedFromFields(number: string, total: string, name: string): ParsedCardText {
  const left = number.trim();
  const right = total.trim();
  const text = left && right ? `${left}/${right}` : left;
  // Do not dictionary-snap typed confirm fields — trust what the user entered.
  const parsed = parseCardOcr({ numberText: text, nameText: '' });
  const typed = name.trim();
  if (typed) {
    parsed.name = cleanNameLine(typed) ?? typed;
    parsed.nameSnapped = false;
    parsed.rawName = typed;
  }
  return parsed;
}

interface FractionHit {
  number: number;
  prefix: string;
  total: number;
  index: number;
}

function findFraction(text: string): FractionHit | null {
  if (!text.trim()) return null;
  const hits: FractionHit[] = [];
  for (const match of text.matchAll(fractionPattern())) {
    const left = cleanPrefix(match[1] ?? '');
    const right = cleanPrefix(match[3] ?? '');
    // TG11/TG30 keeps TG. "MEW 025/165" is a set symbol beside a plain number, so the prefix is dropped.
    const prefix = left && left === right ? left : '';
    const number = Number(fixOcrDigits(match[2] ?? ''));
    const total = Number(fixOcrDigits(match[4] ?? ''));
    if (!Number.isFinite(number) || !Number.isFinite(total)) continue;
    if (number < 1 || number > 400) continue;
    if (total < 10 || total > 400) continue;
    // Unprefixed NN/30 celebration stamps are handled separately — never as the card number.
    // Prefixed subsets like TG11/TG30 are real collector numbers.
    if (!prefix && isCelebrationCollectionFraction(number, total)) continue;
    if (!isPlausibleFraction(number, total, prefix)) continue;
    hits.push({ number, prefix, total, index: match.index ?? 0 });
  }
  if (!hits.length) return null;
  // Prefer fractions that look like real set sizes (3-digit total, number padded style).
  hits.sort((a, b) => fractionRank(b) - fractionRank(a) || a.index - b.index);
  return hits[0];
}

/** Read the NN/30 celebration collection stamp without treating it as card number/total. */
export function findCelebrationIndex(text: string): number | null {
  if (!text.trim()) return null;
  let best: number | null = null;
  for (const match of text.matchAll(fractionPattern())) {
    const left = cleanPrefix(match[1] ?? '');
    const right = cleanPrefix(match[3] ?? '');
    // TG11/TG30 etc. are subset numbers, not celebration stamps.
    if (left || right) continue;
    const number = Number(fixOcrDigits(match[2] ?? ''));
    const total = Number(fixOcrDigits(match[4] ?? ''));
    if (!isCelebrationCollectionFraction(number, total)) continue;
    best = number;
  }
  return best;
}

/**
 * Collector fractions are NNN/TTT with plausible set size. Reject stamp twins that are
 * not the dedicated celebration /30 index (handled via findCelebrationIndex).
 */
export function isPlausibleFraction(number: number, total: number, prefix = ''): boolean {
  if (!Number.isFinite(number) || !Number.isFinite(total)) return false;
  if (number < 1 || total < 10) return false;
  if (total > 400 || number > 400) return false;
  if (!prefix && isCelebrationCollectionFraction(number, total)) return false;
  // Secret rares may exceed official count.
  if (prefix) return true;
  // Other twin stamps (25/25) — almost never a real printed set size.
  if (number === total && total <= 50) return false;
  if (total < 18 && number === total) return false;
  return true;
}

function fractionRank(hit: FractionHit): number {
  let score = 0;
  // Prefer classic 3-digit set totals (086, 128, 165, 198…).
  if (hit.total >= 60) score += 3;
  if (hit.total >= 100) score += 2;
  if (hit.number !== hit.total) score += 2;
  if (hit.number <= hit.total) score += 1;
  if (hit.prefix) score += 1;
  return score;
}

/** SVP 044 / SWSH123 / MEP 093 — promos print a prefix + number with no slash total. */
export function findPromoNumber(text: string): { number: number; setCode: string; index: number } | null {
  if (!text.trim()) return null;
  const hits: { number: number; setCode: string; index: number }[] = [];
  for (const match of text.matchAll(PROMO_PATTERN)) {
    const setCode = (match[1] ?? '').toUpperCase();
    const digits = fixOcrDigits(match[2] ?? '');
    if (!/^\d+$/.test(digits)) continue;
    const number = Number(digits);
    if (!Number.isFinite(number) || number < 1 || number > 999) continue;
    // SWSH without enough digits is usually a set-code OCR scrap, not SWSH001.
    if (setCode === 'SWSH' && digits.length < 3) continue;
    if ((setCode === 'SM' || setCode === 'XY' || setCode === 'BW' || setCode === 'DP') && digits.length < 2) continue;
    hits.push({ number, setCode, index: match.index ?? 0 });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a.index - b.index);
  return hits[hits.length - 1];
}

/** Pull set code (SVI/MEP) and regulation mark (G) from the bottom strip text. */
export function findSetMeta(text: string): { setCode: string; regulationMark: string } {
  if (!text.trim()) return { setCode: '', regulationMark: '' };
  const upper = text.toUpperCase().replace(/[^A-Z0-9/\s]/g, ' ');
  let setCode = '';
  let regulationMark = '';

  // Only accept known catalog codes from OCR — junk like IEEX must not drive matching.
  const tokens = upper.match(/[A-Z]{2,5}|\d{1,2}[A-Z]/g) ?? [];
  for (const token of tokens) {
    if (IGNORE_PREFIX.has(token)) continue;
    if (token === 'EN' || token === 'PT' || token === 'DE' || token === 'FR' || token === 'IT' || token === 'ES') continue;
    if (!isKnownSetCode(token)) continue;
    if (!setCode || token.length >= setCode.length) setCode = token;
  }

  // Regulation mark: a lone letter D–I (modern) near the end of the strip.
  const reg = upper.match(/\b([D-I])\b(?:\s*(?:EN|PT|DE|FR))?/);
  if (reg) regulationMark = reg[1];

  return { setCode, regulationMark };
}

function cleanPrefix(raw: string): string {
  const prefix = raw.toUpperCase().replace(/[^A-Z]/g, '');
  if (!prefix || IGNORE_PREFIX.has(prefix)) return '';
  // A single O/I/S glued to the number is a misread digit (011 → O11), not a set code.
  if (prefix.length === 1 && 'OQDIZSBGL'.includes(prefix)) return '';
  if (!isKnownNumberPrefix(prefix)) return '';
  return prefix;
}

/** Accept real set codes; reject OCR junk glued to digits (REAT11, SRR25). */
export function isKnownNumberPrefix(prefix: string): boolean {
  const p = prefix.toUpperCase().replace(/[^A-Z]/g, '');
  if (!p) return false;
  if (KNOWN_NUMBER_PREFIX.has(p)) return true;
  // Short codes (A, B, …) show up on a few promo prints; keep them soft-eligible.
  return p.length >= 1 && p.length <= 2;
}

/**
 * True when a confirm-field Number value looks like digits (or a known prefix + digits),
 * not OCR soup. Used so junk like REAT11 is never prefilled.
 */
export function isPlausibleCollectorField(value: string): boolean {
  const raw = value.trim();
  if (!raw) return false;
  if (findPromoNumber(raw)) return true;
  const match = raw.match(/^([A-Za-z]{0,5})?\s*([0-9OoQDILl|iZzSsGB]{1,4})$/);
  if (!match) return false;
  const prefixRaw = (match[1] ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  // Only known number prefixes or catalog set codes — not OCR soup like REAT.
  if (prefixRaw && !isKnownNumberPrefix(prefixRaw) && !(prefixRaw in SET_CODE_TO_ID)) return false;
  const digits = fixOcrDigits(match[2] ?? '');
  if (!/^\d{1,4}$/.test(digits)) return false;
  const n = Number(digits);
  return Number.isFinite(n) && n >= 1 && n <= 999;
}

function stripKnownNumbers(text: string): string {
  return text.replace(fractionPattern(), ' ').replace(PROMO_PATTERN, ' ');
}

function findLoneNumber(text: string): { number: number; prefix: string } | null {
  const hits: { number: number; prefix: string; index: number }[] = [];
  // Require a real digit in the token so words like "hello" are not read as 11.
  const re = /([A-Za-z]{0,4})?\s*([0-9OoQDILl|iZzSsGB]*[0-9][0-9OoQDILl|iZzSsGB]*)\b/g;
  for (const match of text.matchAll(re)) {
    const token = match[2] ?? '';
    if (token.length < 2 || token.length > 3) continue;
    const glued = (match[1] ?? '').toUpperCase().replace(/[^A-Z]/g, '');
    // "REAT11" / "Pika25" — letters fused onto digits without a real set code. Soft-skip.
    if (glued && !isKnownNumberPrefix(glued)) continue;
    const prefix = cleanPrefix(match[1] ?? '');
    const digits = fixOcrDigits(token);
    if (!/^\d+$/.test(digits)) continue;
    const number = Number(digits);
    if (!Number.isFinite(number) || number < 1 || number > 400) continue;
    // Ignore HP-like leftovers that are not collector numbers.
    if (number >= 40 && number <= 99 && !prefix && !/\//.test(text)) continue;
    // A lone 100+ without a slash is almost always a misread set total (e.g. 165), not a secret rare.
    if (number > 99 && !prefix) continue;
    hits.push({ number, prefix, index: match.index ?? 0 });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a.index - b.index);
  return hits[hits.length - 1];
}

export function parseName(text: string): string | null {
  if (!text.trim()) return null;
  let best: string | null = null;
  let bestScore = 0;
  for (const rawLine of text.split(/\n+/)) {
    const line = cleanNameLine(rawLine);
    if (!line) continue;
    const letters = line.match(/[A-Za-zÀ-ÿ]/g)?.length ?? 0;
    if (letters < 3) continue;
    const ratio = letters / line.replace(/\s/g, '').length;
    if (ratio < 0.7) continue;
    // Prefer a real name over a short stage label that survived cleaning.
    const score = letters + (ratio > 0.9 ? 3 : 0) + Math.min(line.length, 24) / 24;
    if (score > bestScore) {
      best = line;
      bestScore = score;
    }
  }
  return best;
}

/** True when a cleaned name is plausible English card text, not OCR junk like "SRR". */
export function isPlausibleCardName(name: string): boolean {
  const line = name.trim();
  if (line.length < 3 || line.length > 42) return false;
  const letters = line.match(/[A-Za-zÀ-ÿ]/g) ?? [];
  if (letters.length < 3) return false;
  const compact = letters.join('');
  const vowels = compact.match(/[aeiouyàèéêëìíîïòóôùú]/gi)?.length ?? 0;
  // Short all-consonant scraps are almost always glare / set-symbol noise.
  if (compact.length <= 4 && vowels === 0) return false;
  if (compact.length <= 3 && vowels < 1) return false;
  if (/^(.)\1+$/i.test(compact)) return false;
  // Reject jammed OCR like "rikacnu" / "SJAGeS" that is not mostly lowercase title case.
  const lower = compact.toLowerCase();
  if (compact.length >= 6 && vowels / compact.length < 0.25) return false;
  if (compact.length >= 5 && !/[aeiouy]/i.test(compact.slice(0, 3)) && vowels <= 2) return false;
  void lower;
  return true;
}

function cleanNameLine(raw: string): string | null {
  let line = raw.replace(/[|]/g, 'I');
  line = line.replace(/[^A-Za-zÀ-ÿ'’.&\- ]/g, ' ');
  line = line.replace(/\s+/g, ' ').trim();
  line = line.replace(STAGE, '').trim();
  line = line.replace(/^[\-'.]+|[\-'.]+$/g, '').trim();
  line = tidyName(line);
  if (line.length < 3 || line.length > 42) return null;
  if (/^(hp|basic|stage|pokemon|pokémon|trainer|energy|ability|attack|weakness|resistance|retreat|illus|illustrator)$/i.test(line))
    return null;
  if (!isPlausibleCardName(line)) return null;
  return line;
}

/** Drop a short scrap the reader glues on ("Pikachu uO") without eating real suffixes like ex. */
function tidyName(line: string): string {
  const parts = line.split(/\s+/).filter(Boolean);
  while (parts.length > 1 && parts[parts.length - 1].length <= 2 && !/^(ex|v|gx)$/i.test(parts[parts.length - 1])) parts.pop();
  while (parts.length > 1 && parts[0].length <= 2 && !/^(mr|ms)$/i.test(parts[0])) parts.shift();
  return parts.join(' ');
}
