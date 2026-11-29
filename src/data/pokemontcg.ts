// pokemontcg.io — secondary source, used only to fill prices TCGdex doesn't have.
// It is often slow/unavailable and its prices can lag, so every call is best-effort.
import { fetchJson } from './http';
import { cacheGet, cacheSet } from './cache';
import type { Slot } from './types';

const PTCG = 'https://api.pokemontcg.io/v2';

interface PtSet { id: string; name: string; total: number; releaseDate: string }
interface PtCard {
  number: string;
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

async function findPtSet(tdId: string, name: string): Promise<string | null> {
  const sets = await ptSets();
  const guess = guessPtId(tdId);
  const byId = sets.find((s) => s.id === guess || s.id === tdId);
  if (byId) return byId.id;
  const n = norm(name);
  const byName = sets.filter((s) => norm(s.name) === n);
  return byName.length === 1 ? byName[0].id : null;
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

/** Fills `price` on slots that have none. Mutates and returns how many were filled. */
export async function fillMissingPrices(tdSetId: string, setName: string, slots: Slot[]): Promise<number> {
  const missing = slots.filter((s) => s.price == null && ptKeyFor(s).length);
  if (!missing.length) return 0;
  try {
    const ptId = await findPtSet(tdSetId, setName);
    if (!ptId) return 0;
    const cards: PtCard[] = [];
    for (let page = 1; page <= 4; page++) {
      const res = await fetchJson<{ data: PtCard[]; totalCount: number }>(
        `${PTCG}/cards?q=set.id:${ptId}&pageSize=250&page=${page}&select=number,tcgplayer`,
        { retries: 4, timeoutMs: 20000 },
      );
      cards.push(...res.data);
      if (cards.length >= res.totalCount || !res.data.length) break;
    }
    const byNum = new Map(cards.map((c) => [c.number.replace(/^0+(?=\d)/, '').toLowerCase(), c]));
    let filled = 0;
    for (const s of missing) {
      const c = byNum.get(s.localId.replace(/^0+(?=\d)/, '').toLowerCase());
      const prices = c?.tcgplayer?.prices;
      if (!prices) continue;
      for (const k of ptKeyFor(s)) {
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

