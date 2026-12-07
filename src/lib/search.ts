/**
 * Shared product search: normalize, match, and rank cards / sealed items / sets.
 * Case- and diacritics-insensitive. Card numbers accept 148, #148, 148/191.
 */

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();
}

/** Strip a leading # and leading zeros from a numeric local id fragment. */
export function normalizeCardNumber(value: string): string {
  return normalizeText(value)
    .replace(/^#/, '')
    .replace(/^0+(?=\d)/, '');
}

export interface CardNumberQuery {
  /** Digits before an optional /total, zeros stripped. */
  number?: string;
  /** Digits after /, zeros stripped. */
  total?: string;
  /** Full normalized query without a leading #. */
  raw: string;
  /** True when the query looks like a card number (digits, optional # or /total). */
  isNumberQuery: boolean;
}

/** Parse a search string into a card-number query when it looks like one. */
export function parseCardNumberQuery(query: string): CardNumberQuery {
  const raw = normalizeText(query).replace(/^#/, '').trim();
  const slash = raw.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (slash) {
    return {
      number: normalizeCardNumber(slash[1]),
      total: normalizeCardNumber(slash[2]),
      raw,
      isNumberQuery: true,
    };
  }
  if (/^\d+$/.test(raw)) {
    return { number: normalizeCardNumber(raw), raw, isNumberQuery: true };
  }
  return { raw, isNumberQuery: false };
}

/** Local id without a set total (e.g. "148/191" → "148", "TG01" → "tg01"). */
export function localIdNumber(localId: string): string {
  const n = normalizeText(localId);
  const slash = n.match(/^(.+?)\s*\/\s*\d+$/);
  const head = slash ? slash[1] : n;
  if (/^\d+$/.test(head.replace(/^#/, ''))) return normalizeCardNumber(head);
  return head.replace(/^#/, '');
}

export interface SearchableCard {
  key: string;
  name: string;
  localId: string;
  rarity: string;
  variantLabel: string;
  setId?: string;
  setName?: string;
}

export interface SearchableSealed {
  id: string;
  name: string;
  /** Product kind from sealedKind(), e.g. "Boxes & bundles". */
  kind: string;
  setId?: string;
  setName?: string;
}

export interface SearchableSet {
  id: string;
  name: string;
  seriesName: string;
}

export type MatchField = 'name' | 'number' | 'rarity' | 'variant' | 'kind' | 'set' | 'series';

export interface RankedHit<T> {
  item: T;
  score: number;
  fields: MatchField[];
}

function includesScore(haystack: string, needle: string): number {
  if (!needle || !haystack) return 0;
  if (haystack === needle) return 100;
  if (haystack.startsWith(needle)) return 80;
  const idx = haystack.indexOf(needle);
  if (idx < 0) return 0;
  // Earlier substring hits rank a bit higher.
  return Math.max(40, 70 - Math.min(idx, 30));
}

function tokenIncludes(haystack: string, needle: string): number {
  const direct = includesScore(haystack, needle);
  if (direct) return direct;
  // Multi-word: every query token must appear.
  const tokens = needle.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return 0;
  if (!tokens.every((t) => haystack.includes(t))) return 0;
  return 55;
}

/** Score one card against a query. Higher is better; 0 = no match. */
export function scoreCard(query: string, card: SearchableCard): RankedHit<SearchableCard> | null {
  const q = normalizeText(query);
  if (!q) return null;
  const numQ = parseCardNumberQuery(query);
  const fields: MatchField[] = [];
  let score = 0;

  const name = normalizeText(card.name);
  const rarity = normalizeText(card.rarity);
  const variant = normalizeText(card.variantLabel);
  const setName = normalizeText(card.setName ?? '');
  const localFull = normalizeText(card.localId);
  const localNum = localIdNumber(card.localId);

  if (numQ.isNumberQuery && numQ.number) {
    const idNum = localNum;
    const idFullNum = localIdNumber(localFull);
    if (idNum === numQ.number || idFullNum === numQ.number || normalizeCardNumber(localFull) === numQ.number) {
      score += 120;
      fields.push('number');
      if (numQ.total) {
        const totalPart = localFull.match(/\/\s*(\d+)/);
        if (totalPart && normalizeCardNumber(totalPart[1]) === numQ.total) score += 20;
      }
    } else if (localFull.includes(numQ.number) || idNum.includes(numQ.number)) {
      score += 50;
      fields.push('number');
    }
  }

  const nameScore = tokenIncludes(name, q);
  if (nameScore) {
    score += nameScore;
    fields.push('name');
  }

  // Non-number queries may still match rarity / variant / set.
  if (!numQ.isNumberQuery || fields.includes('name')) {
    const rarityScore = includesScore(rarity, q);
    if (rarityScore) {
      score += Math.round(rarityScore * 0.55);
      fields.push('rarity');
    }
    const variantScore = includesScore(variant, q);
    if (variantScore) {
      score += Math.round(variantScore * 0.6);
      fields.push('variant');
    }
    if (setName) {
      const setScore = includesScore(setName, q);
      if (setScore) {
        score += Math.round(setScore * 0.45);
        fields.push('set');
      }
    }
  } else if (numQ.isNumberQuery && !fields.includes('number')) {
    // Pure number query that didn't match the id — allow rarity/variant only if they contain the digits (rare).
    return null;
  }

  // Also allow matching rarity/variant alone for text queries like "illustration rare" or "reverse".
  if (!fields.length) {
    const rarityScore = tokenIncludes(rarity, q);
    if (rarityScore) {
      score += rarityScore;
      fields.push('rarity');
    }
    const variantScore = tokenIncludes(variant, q);
    if (variantScore) {
      score += variantScore;
      fields.push('variant');
    }
  }

  if (!fields.length || score <= 0) return null;
  return { item: card, score, fields };
}

/** Score a sealed product by name, kind, and set. */
export function scoreSealed(query: string, product: SearchableSealed): RankedHit<SearchableSealed> | null {
  const q = normalizeText(query);
  if (!q) return null;
  const fields: MatchField[] = [];
  let score = 0;

  const name = normalizeText(product.name);
  const kind = normalizeText(product.kind);
  const setName = normalizeText(product.setName ?? '');

  const nameScore = tokenIncludes(name, q);
  if (nameScore) {
    score += nameScore;
    fields.push('name');
  }
  const kindScore = tokenIncludes(kind, q) || includesScore(kind, q);
  if (kindScore) {
    score += Math.round(kindScore * 0.75);
    fields.push('kind');
  }
  if (setName) {
    const setScore = tokenIncludes(setName, q) || includesScore(setName, q);
    if (setScore) {
      score += Math.round(setScore * 0.55);
      fields.push('set');
    }
  }

  if (!fields.length || score <= 0) return null;
  return { item: product, score, fields };
}

/** Score a set by name / series / id. */
export function scoreSet(query: string, set: SearchableSet): RankedHit<SearchableSet> | null {
  const q = normalizeText(query);
  if (!q) return null;
  const fields: MatchField[] = [];
  let score = 0;
  const name = normalizeText(set.name);
  const series = normalizeText(set.seriesName);
  const id = normalizeText(set.id);

  const nameScore = tokenIncludes(name, q) || includesScore(name, q);
  if (nameScore) {
    score += nameScore + 10; // sets slightly preferred in global search when name matches
    fields.push('name');
  }
  const seriesScore = tokenIncludes(series, q) || includesScore(series, q);
  if (seriesScore) {
    score += Math.round(seriesScore * 0.7);
    fields.push('series');
  }
  if (id === q) {
    score += 90;
    fields.push('set');
  }

  if (!fields.length || score <= 0) return null;
  return { item: set, score, fields };
}

function byScoreThenName<T>(
  a: RankedHit<T>,
  b: RankedHit<T>,
  nameOf: (item: T) => string,
): number {
  if (b.score !== a.score) return b.score - a.score;
  return nameOf(a.item).localeCompare(nameOf(b.item), undefined, { sensitivity: 'base' });
}

export function rankCards(query: string, cards: readonly SearchableCard[], limit = 40): RankedHit<SearchableCard>[] {
  const q = query.trim();
  if (!q) return [];
  const hits: RankedHit<SearchableCard>[] = [];
  for (const card of cards) {
    const hit = scoreCard(q, card);
    if (hit) hits.push(hit);
  }
  hits.sort((a, b) => byScoreThenName(a, b, (c) => c.name));
  return hits.slice(0, limit);
}

export function rankSealed(
  query: string,
  products: readonly SearchableSealed[],
  limit = 40,
): RankedHit<SearchableSealed>[] {
  const q = query.trim();
  if (!q) return [];
  const hits: RankedHit<SearchableSealed>[] = [];
  for (const p of products) {
    const hit = scoreSealed(q, p);
    if (hit) hits.push(hit);
  }
  hits.sort((a, b) => byScoreThenName(a, b, (p) => p.name));
  return hits.slice(0, limit);
}

export function rankSets(query: string, sets: readonly SearchableSet[], limit = 20): RankedHit<SearchableSet>[] {
  const q = query.trim();
  if (!q) return [];
  const hits: RankedHit<SearchableSet>[] = [];
  for (const s of sets) {
    const hit = scoreSet(q, s);
    if (hit) hits.push(hit);
  }
  hits.sort((a, b) => byScoreThenName(a, b, (s) => s.name));
  return hits.slice(0, limit);
}

export type GlobalKind = 'card' | 'sealed' | 'set';

export interface GlobalHit {
  kind: GlobalKind;
  id: string;
  title: string;
  subtitle: string;
  score: number;
  setId?: string;
  slotKey?: string;
  sealedId?: string;
  fields: MatchField[];
}

/** Merge ranked cards, sealed products, and sets into one global list. */
export function rankGlobal(
  query: string,
  input: {
    cards?: readonly SearchableCard[];
    sealed?: readonly SearchableSealed[];
    sets?: readonly SearchableSet[];
  },
  limit = 30,
): GlobalHit[] {
  const q = query.trim();
  if (!q) return [];
  const out: GlobalHit[] = [];

  for (const hit of rankCards(q, input.cards ?? [], limit)) {
    const c = hit.item;
    out.push({
      kind: 'card',
      id: `card:${c.setId ?? ''}:${c.key}`,
      title: `#${c.localId} ${c.name}`,
      subtitle: [c.variantLabel, c.rarity, c.setName].filter(Boolean).join(' · '),
      score: hit.score,
      setId: c.setId,
      slotKey: c.key,
      fields: hit.fields,
    });
  }
  for (const hit of rankSealed(q, input.sealed ?? [], limit)) {
    const p = hit.item;
    out.push({
      kind: 'sealed',
      id: `sealed:${p.setId ?? ''}:${p.id}`,
      title: p.name,
      subtitle: [p.kind, p.setName].filter(Boolean).join(' · '),
      score: hit.score,
      setId: p.setId,
      sealedId: p.id,
      fields: hit.fields,
    });
  }
  for (const hit of rankSets(q, input.sets ?? [], limit)) {
    const s = hit.item;
    out.push({
      kind: 'set',
      id: `set:${s.id}`,
      title: s.name,
      subtitle: s.seriesName,
      score: hit.score,
      setId: s.id,
      fields: hit.fields,
    });
  }

  out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  return out.slice(0, limit);
}
