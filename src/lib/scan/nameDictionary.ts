import dictionaryNames from "./cardNameDictionary.json";

export type NameSnap = {
  name: string;
  score: number;
  from: "exact" | "prefix" | "token" | "edit";
};

const NAMES: string[] = Array.isArray(dictionaryNames)
  ? (dictionaryNames as string[])
  : [];

const GARBAGE = new Set([
  "sua",
  "ree",
  "pee",
  "re",
  "the",
  "and",
  "of",
  "a",
  "an",
  "to",
  "ex",
  "gx",
  "v",
  "vmax",
  "vstar",
  "basic",
  "stage",
  "hp",
  "holo",
  "rare",
]);

export function normalizeNameKey(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isGarbageToken(token: string): boolean {
  const t = token.toLowerCase();
  if (t.length <= 1) return true;
  if (GARBAGE.has(t)) return true;
  // Mostly consonants / nonsense short blobs
  if (t.length <= 3 && !/[aeiouy]/.test(t)) return true;
  return false;
}

function tokenize(value: string): string[] {
  return normalizeNameKey(value)
    .split(/[\s'-]+/)
    .filter((t) => t.length >= 2 && !isGarbageToken(t));
}

const NORMALIZED = NAMES.map((name) => ({
  name,
  key: normalizeNameKey(name),
  tokens: tokenize(name),
}));

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const prev = new Array<number>(cols);
  const curr = new Array<number>(cols);
  for (let j = 0; j < cols; j++) prev[j] = j;
  for (let i = 1; i < rows; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j < cols; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j < cols; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

/** Extract plausible name phrases from raw OCR. */
export function extractNameCandidates(raw: string): string[] {
  const cleaned = raw
    .replace(/[|]/g, "I")
    .replace(/[^A-Za-z0-9\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];

  const out = new Set<string>();
  out.add(cleaned);

  // Drop leading stage/basic noise
  const withoutStage = cleaned.replace(
    /^(basic|stage\s*[12]|baby|restored|legend|level[- ]?up)\s+/i,
    "",
  );
  if (withoutStage !== cleaned) out.add(withoutStage.trim());

  // Token windows of 1–4 non-garbage tokens
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const useful = tokens.filter((t) => !isGarbageToken(t));
  for (let len = Math.min(4, useful.length); len >= 1; len--) {
    for (let i = 0; i + len <= useful.length; i++) {
      out.add(useful.slice(i, i + len).join(" "));
    }
  }

  return [...out].filter((s) => s.length >= 3).slice(0, 24);
}

/**
 * Snap noisy OCR text to the closest catalog card name.
 * Returns null when nothing is confidently close.
 */
export function snapToCatalogName(
  rawOcr: string,
  opts?: { minScore?: number },
): NameSnap | null {
  const minScore = opts?.minScore ?? 0.55;
  const phrases = extractNameCandidates(rawOcr);
  if (!phrases.length) return null;

  let best: NameSnap | null = null;

  for (const phrase of phrases) {
    const key = normalizeNameKey(phrase);
    if (!key || key.length < 3) continue;
    const phraseTokens = tokenize(phrase);
    if (!phraseTokens.length) continue;

    for (const entry of NORMALIZED) {
      // Exact
      if (entry.key === key) {
        const hit: NameSnap = { name: entry.name, score: 1, from: "exact" };
        if (!best || hit.score > best.score) best = hit;
        continue;
      }

      // Prefix (OCR truncated)
      if (
        entry.key.startsWith(key) ||
        key.startsWith(entry.key.slice(0, Math.min(entry.key.length, key.length)))
      ) {
        const overlap = Math.min(entry.key.length, key.length);
        const score =
          overlap / Math.max(entry.key.length, key.length) +
          (entry.key.startsWith(key) ? 0.15 : 0);
        if (score >= minScore && (!best || score > best.score)) {
          best = { name: entry.name, score: Math.min(0.98, score), from: "prefix" };
        }
      }

      // Token overlap
      if (phraseTokens.length && entry.tokens.length) {
        let matched = 0;
        for (const t of phraseTokens) {
          if (
            entry.tokens.some(
              (et) =>
                et === t ||
                (t.length >= 4 && (et.startsWith(t) || t.startsWith(et))) ||
                (t.length >= 5 && levenshtein(et, t) <= 1),
            )
          ) {
            matched++;
          }
        }
        const score =
          matched / Math.max(phraseTokens.length, Math.min(3, entry.tokens.length));
        if (matched > 0 && score >= minScore && (!best || score > best.score)) {
          best = { name: entry.name, score: Math.min(0.95, score * 0.92), from: "token" };
        }
      }

      // Edit distance on compact keys (skip very dissimilar lengths)
      if (Math.abs(entry.key.length - key.length) <= 4 && key.length >= 4) {
        const dist = levenshtein(entry.key, key);
        const maxLen = Math.max(entry.key.length, key.length);
        const score = 1 - dist / maxLen;
        if (dist <= 3 && score >= minScore && (!best || score > best.score)) {
          best = { name: entry.name, score: Math.min(0.9, score), from: "edit" };
        }
      }
    }
  }

  if (!best || best.score < minScore) return null;
  return best;
}

/** All dictionary names (for tests / tooling). */
export function listCatalogNames(): readonly string[] {
  return NAMES;
}
