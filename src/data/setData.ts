// Loads one set's full card list + prices on demand, and caches it on this device.
import { cacheGet, cacheSet } from './cache';
import { mapPool } from './http';
import { fillMissingPrices } from './pokemontcg';
import { buildSlots, sortSlots } from './buildSlots';
import { logoImage, td } from './tcgdex';
import type { SetData, SetSummary } from './types';

export const SET_SCHEMA = 3;
const key = (id: string) => `set:${id}`;

export type Progress = (done: number, total: number, label: string) => void;

export async function getCachedSet(id: string): Promise<SetData | undefined> {
  const s = await cacheGet<SetData>(key(id));
  return s && s.schema === SET_SCHEMA ? s : undefined;
}

/** Downloads (or re-downloads) a set's cards, variants and prices. */
export async function fetchSet(summary: Pick<SetSummary, 'id' | 'name' | 'isPromoSet'>, onProgress?: Progress): Promise<SetData> {
  onProgress?.(0, 1, 'Loading card list…');
  const set = await td.set(summary.id);
  const briefs = set.cards ?? [];
  const cards = await mapPool(
    briefs,
    8,
    async (b) => {
      try {
        return await td.card(b.id);
      } catch {
        // If one card's details fail, keep a basic slot rather than dropping the card.
        return { ...b, set: { id: set.id, name: set.name } };
      }
    },
    (d, t) => onProgress?.(d, t, `Loading cards ${d} of ${t}…`),
  );
  const isPromoSet = summary.isPromoSet;
  let slots = cards.flatMap((c) => buildSlots(c, isPromoSet));
  onProgress?.(briefs.length, briefs.length, 'Filling in missing prices…');
  await fillMissingPrices(set.id, set.name, slots);
  slots = sortSlots(slots, isPromoSet);
  const dates = slots.map((s) => s.priceDate).filter(Boolean) as string[];
  const data: SetData = {
    id: set.id,
    name: set.name,
    seriesName: set.serie?.name ?? '',
    releaseDate: set.releaseDate,
    logo: logoImage(set.logo),
    total: set.cardCount?.total ?? briefs.length,
    official: set.cardCount?.official ?? briefs.length,
    isPromoSet,
    slots,
    cardsFetchedAt: Date.now(),
    pricesFetchedAt: Date.now(),
    pricesUpdatedAt: dates.sort().at(-1),
    schema: SET_SCHEMA,
  };
  await cacheSet(key(set.id), data);
  return data;
}

/** Load from cache, else download. */
export async function loadSet(summary: Pick<SetSummary, 'id' | 'name' | 'isPromoSet'>, onProgress?: Progress) {
  return (await getCachedSet(summary.id)) ?? fetchSet(summary, onProgress);
}
