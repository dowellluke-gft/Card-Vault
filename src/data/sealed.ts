// Sealed products per set (booster boxes, ETBs, bundles, collections, tins…) with TCGplayer market prices.
// Built nightly by scripts/build-sealed.mjs and published with the site as static files.
import { cacheGet, cacheSet } from './cache';

export interface SealedProduct {
  /** TCGplayer product id */
  id: number;
  name: string;
  price: number | null;
  image?: string;
  url?: string;
  group?: string;
}

export interface SealedData {
  setId: string;
  updatedAt: string;
  products: SealedProduct[];
}

export interface SealedIndex {
  updatedAt: string;
  sets: Record<string, { count: number }>;
}

const MAX_AGE = 12 * 60 * 60 * 1000;
const memory = new Map<string, SealedData | null>();
const base = `${import.meta.env.BASE_URL}data/sealed/`;

async function fetchJsonOrNull<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

let indexPromise: Promise<SealedIndex | null> | null = null;
export function loadSealedIndex(): Promise<SealedIndex | null> {
  indexPromise ??= (async () => {
    const cached = await cacheGet<{ at: number; data: SealedIndex }>('sealed:index');
    if (cached && Date.now() - cached.at < MAX_AGE) return cached.data;
    const fresh = await fetchJsonOrNull<SealedIndex>(`${base}index.json`);
    if (fresh) await cacheSet('sealed:index', { at: Date.now(), data: fresh });
    return fresh ?? cached?.data ?? null;
  })();
  return indexPromise;
}

export function getSealedFromMemory(setId: string): SealedData | null | undefined {
  return memory.get(setId);
}

/** Sealed products for a set (cached on this device for 12 hours). null = none published for this set. */
export async function loadSealed(setId: string): Promise<SealedData | null> {
  if (memory.has(setId)) return memory.get(setId)!;
  const key = `sealed:${setId}`;
  const cached = await cacheGet<{ at: number; data: SealedData | null }>(key);
  if (cached && Date.now() - cached.at < MAX_AGE) {
    memory.set(setId, cached.data);
    return cached.data;
  }
  const index = await loadSealedIndex();
  let data: SealedData | null = null;
  if (index?.sets[setId]) data = await fetchJsonOrNull<SealedData>(`${base}${encodeURIComponent(setId)}.json`);
  const result = data ?? cached?.data ?? null;
  memory.set(setId, result);
  if (data || index) await cacheSet(key, { at: Date.now(), data: result });
  return result;
}

/** Product type, used to group the list the way a collector thinks about it. */
export function sealedKind(name: string): string {
  const n = name.toLowerCase();
  if (/\bcase\b/.test(n)) return 'Cases';
  if (/display/.test(n)) return 'Displays';
  if (/booster box|elite trainer box|booster bundle|build & battle|prerelease/.test(n)) return 'Boxes & bundles';
  if (/booster pack|blister|sleeved|art bundle|checklane/.test(n)) return 'Packs & blisters';
  if (/collection|tin|premium|chest|binder|box/.test(n)) return 'Collections & tins';
  return 'Other';
}

export const SEALED_KIND_ORDER = ['Packs & blisters', 'Boxes & bundles', 'Collections & tins', 'Displays', 'Cases', 'Other'];
