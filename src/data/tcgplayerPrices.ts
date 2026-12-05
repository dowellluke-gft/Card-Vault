// Fills card prices the card databases don't have, from TCGplayer's own daily price data (via TCGCSV),
// published with the site by the nightly job (scripts/build-sealed.mjs → public/data/prices/<setId>.json).
import { cacheGet, cacheSet } from './cache';
import type { Slot } from './types';

interface TpCard {
  id: number;
  name: string;
  /** TCGplayer sub-type ("Normal", "Holofoil", "Reverse Holofoil", "1st Edition Holofoil"…) -> market price */
  prices: Record<string, number>;
}
interface TpSet {
  setId: string;
  updatedAt: string;
  cards: Record<string, TpCard[]>;
}

const MAX_AGE = 12 * 60 * 60 * 1000;
const memory = new Map<string, Promise<TpSet | null>>();

export function loadCardPrices(setId: string): Promise<TpSet | null> {
  let p = memory.get(setId);
  if (!p) {
    p = (async () => {
      const key = `tpprices:${setId}`;
      const cached = await cacheGet<{ at: number; data: TpSet | null }>(key);
      if (cached && Date.now() - cached.at < MAX_AGE) return cached.data;
      try {
        if (typeof window === 'undefined') return null;
        const res = await fetch(`${import.meta.env.BASE_URL}data/prices/${encodeURIComponent(setId)}.json`, { cache: 'no-cache' });
        const data = res.ok ? ((await res.json()) as TpSet) : null;
        await cacheSet(key, { at: Date.now(), data });
        return data;
      } catch {
        return cached?.data ?? null;
      }
    })();
    memory.set(setId, p);
  }
  return p;
}

const numKey = (n: string) => n.split('/')[0].trim().replace(/^([a-z]*)0+(?=\d)/i, '$1').toLowerCase();
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Pokémon -> Pokemon
    .toLowerCase()
    .replace(/♀/g, 'f')
    .replace(/♂/g, 'm')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '');
const firstWord = (s: string) => norm(s.split(/\s+/)[0] ?? '');
/** "Masquerain - 111 [Staff]" -> base name "Masquerain" and tags ["staff"] */
function parseName(n: string) {
  const tags = [...n.matchAll(/[[(]([^\])]+)[\])]/g)].map((m) => m[1].toLowerCase());
  const base = n.replace(/[[(][^\])]*[\])]/g, '').replace(/\s+-\s+[A-Za-z]*\d+[A-Za-z]*\s*$/, '').trim();
  return { base, tags };
}
const sameName = (a: string, b: string) => {
  const x = norm(a), y = norm(b);
  return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x));
};

function subTypesFor(s: Slot, single: boolean): string[] {
  const parts = s.variantKey.split('.');
  const type = parts[0];
  if (parts.some((p) => p.startsWith('1st-edition'))) return type === 'normal' ? ['1st Edition Normal', '1st Edition'] : ['1st Edition Holofoil', '1st Edition'];
  if (type === 'normal') return ['Normal'];
  if (type === 'holo') return ['Holofoil'];
  if (type === 'reverse') return ['Reverse Holofoil', 'Holofoil'];
  return single ? ['Holofoil', 'Normal', 'Reverse Holofoil'] : [];
}

/** Words a TCGplayer listing name must contain for each special part of a printing. */
const KEYWORD: Record<string, string> = {
  pokeball: 'poke ball',
  masterball: 'master ball',
  'pokemon-center': 'pokemon center',
  'set-logo': 'set logo',
};
const SKIP_PARTS = new Set(['normal', 'holo', 'reverse', 'unlimited', 'standard']);

/**
 * Which TCGplayer listing is this exact printing. Plain printings use the plain listing. A special printing
 * (stamp, Shadowless, jumbo, Cosmos / Poké Ball / Master Ball foil…) only matches a listing named for it —
 * otherwise it stays unpriced rather than borrowing the regular card's price.
 */
function pickListing(s: Slot, candidates: TpCard[], cardHasPlainPrinting: boolean): TpCard | undefined {
  const parts = s.variantKey.split('.').filter((p) => !SKIP_PARTS.has(p) && !p.startsWith('1st-edition') && p !== 'pending' && p !== 'custom');
  // A card whose only regular printing has a special foil (e.g. a Gold Holo secret rare) is that card's plain listing.
  const special = parts.length > 0 && !(parts.length === 1 && s.variantKey.split('.').length === 2 && !cardHasPlainPrinting && /^(holo|reverse)$/.test(s.variantKey.split('.')[0]) && !/jumbo|stamp/.test(parts[0]));
  const withTags = candidates.map((c) => ({ c, tags: parseName(c.name).tags.join(' ') }));
  if (special) {
    const words = parts.map((p) => KEYWORD[p] ?? p.replace(/-/g, ' '));
    return withTags.find((x) => words.every((w) => norm(x.tags).includes(norm(w))))?.c;
  }
  const plain = withTags.filter((x) => !x.tags);
  if (plain.length) return plain[0].c;
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** A TCGplayer product's market price, looked up by its product id in these sets' price data. */
export async function priceByProductId(setIds: string[], productId: number): Promise<{ price: number; date: string } | null> {
  for (const id of setIds) {
    const data = await loadCardPrices(id);
    for (const list of Object.values(data?.cards ?? {})) {
      const c = list.find((x) => x.id === productId);
      const v = c && Object.values(c.prices).find((x) => x != null);
      if (v != null) return { price: Math.round(v * 100) / 100, date: data!.updatedAt };
    }
  }
  return null;
}

/** Fills `price` (and the TCGplayer product, used for a last-resort picture) on slots that have no price. */
export async function fillFromTcgplayer(tdSetId: string, slots: Slot[]): Promise<number> {
  if (!slots.some((s) => s.price == null)) return 0;
  const data = await loadCardPrices(tdSetId);
  if (!data) return 0;
  const perCard = new Map<string, number>();
  for (const s of slots) perCard.set(s.cardId, (perCard.get(s.cardId) ?? 0) + 1);
  let filled = 0;
  for (const s of slots) {
    if (s.price != null) continue;
    const atNumber = data.cards[numKey(s.localId)] ?? [];
    let candidates = atNumber.filter((c) => sameName(parseName(c.name).base, s.name));
    // TCGplayer abbreviates some names ("Bubbly W Energy" for "Bubbly Water Energy"): when only one listing has
    // this card number, a matching first word is enough.
    if (!candidates.length && atNumber.length === 1 && firstWord(parseName(atNumber[0].name).base) === firstWord(s.name)) candidates = atNumber;
    const plainExists = slots.some((x) => x !== s && x.cardId === s.cardId && /^(normal|holo|reverse)(\.unlimited)?$/.test(x.variantKey));
    const listing = pickListing(s, candidates, plainExists);
    if (!listing) continue;
    const single = perCard.get(s.cardId) === 1 || !!s.placeholder;
    const keys = subTypesFor(s, single);
    const available = Object.keys(listing.prices);
    if (single && available.length === 1 && !keys.includes(available[0])) keys.push(available[0]);
    const k = keys.find((x) => listing.prices[x] != null);
    if (!k) continue;
    s.price = Math.round(listing.prices[k] * 100) / 100;
    s.priceSource = 'tcgplayer';
    s.priceDate = data.updatedAt;
    s.tcgplayerProductId ??= listing.id;
    filled++;
  }
  return filled;
}
