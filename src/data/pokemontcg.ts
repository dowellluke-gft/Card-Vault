// pokemontcg.io — secondary source, used only to fill prices TCGdex doesn't have.
// It is often slow/unavailable and its prices can lag, so every call is best-effort.
import { fetchJson } from './http';
import { cacheGet, cacheSet } from './cache';
import type { Slot } from './types';

const PTCG = 'https://api.pokemontcg.io/v2';

interface PtSet { id: string; name: string; total: number; releaseDate: string }
interface PtCard {
  number: string;
  name?: string;
  images?: { small?: string; large?: string };
  tcgplayer?: { updatedAt?: string; prices?: Record<string, { market?: number | null; mid?: number | null }> };
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

/** TCGdex ids look like sv03.5 / swsh12.5 / me01; pokemontcg.io uses sv3pt5 / swsh12pt5 / me1. */
function guessPtId(tdId: string) {
  return tdId.replace(/\.5/, 'pt5').replace(/([a-z]+)0+(\d)/i, '$1$2');
}

async function ptSets(): Promise<PtSet[]> {
  const cached = await cacheGet<{ at: number; sets: PtSet[] }>('ptcg:sets');
  if (cached && Date.now() - cached.at < 7 * 864e5) return cached.sets;
  const res = await fetchJson<{ data: PtSet[] }>(`${PTCG}/sets?pageSize=250&select=id,name,total,releaseDate`, {
    retries: 4,
    timeoutMs: 15000,
  });
  await cacheSet('ptcg:sets', { at: Date.now(), sets: res.data });
  return res.data;
}

/** Sets the two databases name or number differently. */
const PT_ID: Record<string, string> = {
  '30th': 'me55',
  '30th-c': 'me55c',
  cel25cc: 'cel25c',
  'swsh4.5sv': 'swsh45sv',
  'swsh12.5gg': 'swsh12pt5gg',
};

async function findPtSet(tdId: string, name: string, total?: number): Promise<string | null> {
  const sets = await ptSets();
  if (PT_ID[tdId] && sets.some((s) => s.id === PT_ID[tdId])) return PT_ID[tdId];
  const guess = guessPtId(tdId);
  const byId = sets.find((s) => s.id === guess || s.id === tdId);
  if (byId) return byId.id;
  const n = norm(name);
  const byName = sets.filter((s) => norm(s.name) === n);
  if (byName.length === 1) return byName[0].id;
  // Last resort: same card count and every word of our name appears in theirs (e.g. "30th Classic Collection").
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const loose = sets.filter((s) => (!total || s.total === total) && words.every((w) => s.name.toLowerCase().includes(w)));
  return loose.length === 1 ? loose[0].id : null;
}

function ptKeyFor(slot: Slot): string[] {
  const v = slot.variantKey.split('.');
  const type = v[0];
  const first = slot.variantKey.includes('1st-edition');
  // Only plain printings — special foils / stamps are priced separately and ptcg doesn't list them.
  const special = v.length > 1 && !first && !(v.length === 2 && v[1] === 'unlimited');
  if (special) return [];
  if (first) return type === 'normal' ? ['1stEditionNormal', '1stEdition'] : ['1stEditionHolofoil'];
  if (type === 'normal') return ['normal', 'unlimited'];
  if (type === 'holo') return ['holofoil', 'unlimitedHolofoil'];
  if (type === 'reverse') return ['reverseHolofoil'];
  return [];
}

/**
 * Fills in what TCGdex doesn't have yet: `price` on slots without one, and the card picture when TCGdex has none.
 * Mutates the slots and returns how many prices were filled.
 */
export async function fillMissingPrices(tdSetId: string, setName: string, slots: Slot[], total?: number): Promise<number> {
  const needsPrice = (s: Slot) => s.price == null && (ptKeyFor(s).length || slots.filter((x) => x.cardId === s.cardId).length === 1);
  const missing = slots.filter((s) => needsPrice(s) || !s.image);
  if (!missing.length) return 0;
  try {
    const ptId = await findPtSet(tdSetId, setName, total);
    if (!ptId) return 0;
    const cards: PtCard[] = [];
    for (let page = 1; page <= 4; page++) {
      const res = await fetchJson<{ data: PtCard[]; totalCount: number }>(
        `${PTCG}/cards?q=set.id:${ptId}&pageSize=250&page=${page}&select=number,name,images,tcgplayer`,
        { retries: 4, timeoutMs: 20000 },
      );
      cards.push(...res.data);
      if (cards.length >= res.totalCount || !res.data.length) break;
    }
    const numKey = (n: string) => n.replace(/^[A-Za-z]*?0*(?=\d)/, (m) => m.replace(/0+$/, '')).toLowerCase();
    const byNum = new Map(cards.map((c) => [numKey(c.number), c]));
    const sameName = (a: string, b: string) => {
      const x = norm(a), y = norm(b);
      return x === y || x.startsWith(y) || y.startsWith(x);
    };
    // Cards grouped by name, in number order — subsets are sometimes numbered differently in the two sources
    // (e.g. CC001 vs 4), so name is the fallback. Same-named cards (two halves of a LEGEND) pair up in order.
    const byName = new Map<string, PtCard[]>();
    for (const c of [...cards].sort((a, b) => numKey(a.number).localeCompare(numKey(b.number), undefined, { numeric: true }))) {
      const n = norm(c.name ?? '');
      byName.set(n, [...(byName.get(n) ?? []), c]);
    }
    const ourSameName = new Map<string, Slot[]>();
    for (const s of slots) {
      const n = norm(s.name);
      const list = ourSameName.get(n) ?? [];
      if (!list.some((x) => x.cardId === s.cardId)) list.push(s);
      ourSameName.set(n, list);
    }
    const matchFor = (s: Slot): PtCard | undefined => {
      const num = byNum.get(numKey(s.localId));
      // A number match only counts when the names agree, so a numbering difference can't pull in the wrong card.
      if (num && sameName(num.name ?? '', s.name)) return num;
      const n = norm(s.name);
      let group = byName.get(n);
      if (!group) {
        const loose = [...byName.entries()].filter(([k]) => k.startsWith(n) || n.startsWith(k));
        if (loose.length === 1) group = loose[0][1];
      }
      if (!group) return undefined;
      if (group.length === 1) return group[0];
      const ours = (ourSameName.get(n) ?? []).sort((a, b) => numKey(a.localId).localeCompare(numKey(b.localId), undefined, { numeric: true }));
      const i = ours.findIndex((x) => x.cardId === s.cardId);
      return ours.length === group.length && i >= 0 ? group[i] : undefined;
    };
    const slotsPerCard = new Map<string, number>();
    for (const s of slots) slotsPerCard.set(s.cardId, (slotsPerCard.get(s.cardId) ?? 0) + 1);
    let filled = 0;
    for (const s of missing) {
      const c = matchFor(s);
      if (!s.image && c?.images?.small) s.image = c.images.small;
      const prices = c?.tcgplayer?.prices;
      if (!prices || !needsPrice(s)) continue;
      const keys = ptKeyFor(s);
      // A card with a single printing on both sides is the same card even if the labels differ (Normal vs Holofoil).
      const priceKeys = Object.keys(prices);
      if (slotsPerCard.get(s.cardId) === 1 && priceKeys.length === 1) keys.push(priceKeys[0]);
      for (const k of keys) {
        const p = prices[k];
        const val = p?.market ?? p?.mid;
        if (typeof val === 'number' && val > 0) {
          s.price = Math.round(val * 100) / 100;
          s.priceSource = 'pokemontcg';
          s.priceDate = c?.tcgplayer?.updatedAt?.replace(/\//g, '-');
          filled++;
          break;
        }
      }
    }
    return filled;
  } catch {
    return 0; // best effort only
  }
}

