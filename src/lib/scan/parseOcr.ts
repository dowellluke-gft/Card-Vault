// Turn raw OCR text from a card photo into a collector number, set size, and name.
// The number crop is noisy (0/O, 1/I), so digit fixes apply only to the fraction.

export interface ParsedCardText {
  /** Numeric collector number, leading zeros removed. Null when no fraction was found. */
  number: number | null;
  /** Letters in front of the number, such as TG or SV. Empty when there is no prefix. */
  prefix: string;
  /** Printed set size after the slash (the official count, not secrets). */
  total: number | null;
  name: string | null;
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
const IGNORE_PREFIX = new Set(['NO', 'HP', 'LV', 'N', 'ILLUS', 'ILL']);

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
]);

const FRACTION_SOURCE =
  '([A-Za-z]{0,4})?\\s*([0-9OoQDILl|iZzSsGB]{1,3})\\s*[\\/\\\\|]\\s*([A-Za-z]{0,4})?\\s*([0-9OoQDILl|iZzSsGB]{2,3})';

function fractionPattern() {
  return new RegExp(FRACTION_SOURCE, 'g');
}

const STAGE =
  /^(?:basic|stage\s*[12]|stage1|stage2|item|supporter|stadium|tool|special\s+energy|pok[eé]mon tool)\b[\s.:-]*/i;

export function fixOcrDigits(raw: string): string {
  return raw.replace(/[OoQDILl|iZzSsGB]/g, (ch) => DIGIT_FIX[ch] ?? ch);
}

export function parseCardOcr(input: { numberText?: string; nameText?: string; fullText?: string }): ParsedCardText {
  const numberText = input.numberText ?? '';
  const nameText = input.nameText ?? '';
  const fullText = input.fullText ?? '';
  const fraction = findFraction(numberText) ?? findFraction(fullText);
  // Also salvage a lone number from the band when the slash total is washed out by glare.
  const lone = fraction ? null : findLoneNumber(numberText) ?? findLoneNumber(fullText);
  const name = parseName(nameText) ?? parseName(stripFractions(fullText));
  return {
    number: fraction?.number ?? lone?.number ?? null,
    prefix: fraction?.prefix ?? lone?.prefix ?? '',
    total: fraction?.total ?? null,
    name,
    rawNumber: (numberText || fullText).trim(),
    rawName: nameText.trim(),
  };
}

/** Rebuild a parse from the confirm-step fields (number, set total, name). */
export function parsedFromFields(number: string, total: string, name: string): ParsedCardText {
  const left = number.trim();
  const right = total.trim();
  const text = left && right ? `${left}/${right}` : left;
  const parsed = parseCardOcr({ numberText: text, nameText: name });
  if (!parsed.name && name.trim()) parsed.name = cleanNameLine(name.trim());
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
    hits.push({ number, prefix, total, index: match.index ?? 0 });
  }
  if (!hits.length) return null;
  // The collector number is the last fraction on the card; attack text rarely looks like one.
  hits.sort((a, b) => a.index - b.index);
  return hits[hits.length - 1];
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
  const match = raw.match(/^([A-Za-z]{0,4})?\s*([0-9OoQDILl|iZzSsGB]{1,3})$/);
  if (!match) return false;
  const prefixRaw = (match[1] ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  if (prefixRaw && !isKnownNumberPrefix(prefixRaw)) return false;
  const digits = fixOcrDigits(match[2] ?? '');
  if (!/^\d{1,3}$/.test(digits)) return false;
  const n = Number(digits);
  return Number.isFinite(n) && n >= 1 && n <= 400;
}

function stripFractions(text: string): string {
  return text.replace(fractionPattern(), ' ');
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
