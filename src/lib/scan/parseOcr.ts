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
  const name = parseName(nameText) ?? parseName(stripFractions(fullText));
  return {
    number: fraction?.number ?? null,
    prefix: fraction?.prefix ?? '',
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
  return prefix;
}

function stripFractions(text: string): string {
  return text.replace(fractionPattern(), ' ');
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
  return line;
}

/** Drop a short scrap the reader glues on ("Pikachu uO") without eating real suffixes like ex. */
function tidyName(line: string): string {
  const parts = line.split(/\s+/).filter(Boolean);
  while (parts.length > 1 && parts[parts.length - 1].length <= 2 && !/^(ex|v|gx)$/i.test(parts[parts.length - 1])) parts.pop();
  while (parts.length > 1 && parts[0].length <= 2 && !/^(mr|ms)$/i.test(parts[0])) parts.shift();
  return parts.join(' ');
}
