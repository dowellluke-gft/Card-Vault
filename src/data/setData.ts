// Loads one set's full card list + prices on demand, and caches it on this device.
import { cacheGet, cacheSet } from './cache';
import { mapPool } from './http';
import { fillMissingPrices } from './pokemontcg';
import { buildSlots, sortSlots } from './buildSlots';
import { logoImage, td } from './tcgdex';
import type { SetData, SetSummary, Slot } from './types';

export const SET_SCHEMA = 4;
const key = (id: string) => `set:${id}`;

export type Progress = (done: number, total: number, label: string) => void;

export async function getCachedSet(id: string): Promise<SetData | undefined> {
  const s = await cacheGet<SetData>(key(id));
  return s && s.schema === SET_SCHEMA ? s : undefined;
}

/** Downloads (or re-downloads) a set's cards, variants and prices. */
export async function fetchSet(summary: Pick<SetSummary, 'id' | 'name' | 'isPromoSet'>, onProgress?: Progress): Promise<SetData> {
  onProgress?.(0, 1, 'Loading card list…');
  // On a refresh, a card that fails to download keeps its previously saved details and price.
  const previous = await getCachedSet(summary.id);
  const reused = new Map<string, Slot[]>();
  const set = await td.set(summary.id);
  const briefs = set.cards ?? [];
  const failedIds: string[] = [];
  const cards = await mapPool(
    briefs,
    8,
    async (b) => {
      try {
        return await td.card(b.id);
      } catch {
        const prev = previous?.slots.filter((x) => x.cardId === b.id && !previous.incompleteIds?.includes(b.id));
        if (prev?.length) {
          reused.set(b.id, prev);
          return null;
        }
        // Otherwise keep a basic slot rather than dropping the card.
        failedIds.push(b.id);
        return { ...b, set: { id: set.id, name: set.name } };
      }
    },
    (d, t) => onProgress?.(d, t, `Loading cards ${d} of ${t}…`),
  );
  const isPromoSet = summary.isPromoSet;
  const setWide = setWideStamps(cards.filter((c): c is NonNullable<typeof c> => !!c));
  let slots = cards.flatMap((c, i) => (c ? buildSlots(c, isPromoSet, setWide) : reused.get(briefs[i].id) ?? []));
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
    incompleteCards: failedIds.length || undefined,
    incompleteIds: failedIds.length ? failedIds : undefined,
    setWideStamps: setWide.size ? [...setWide] : undefined,
    schema: SET_SCHEMA,
  };
  await cacheSet(key(set.id), data);
  return data;
}

/** Load from cache, else download. */
export async function loadSet(summary: Pick<SetSummary, 'id' | 'name' | 'isPromoSet'>, onProgress?: Progress) {
  return (await getCachedSet(summary.id)) ?? fetchSet(summary, onProgress);
}

/** A stamp on at least half the cards of a set is part of its normal printing (e.g. an anniversary stamp). */
function setWideStamps(cards: { variants_detailed?: { stamp?: string[] }[] }[]): Set<string> {
  const counts = new Map<string, number>();
  for (const c of cards) {
    const stamps = new Set((c.variants_detailed ?? []).flatMap((v) => v.stamp ?? []));
    for (const st of stamps) counts.set(st, (counts.get(st) ?? 0) + 1);
  }
  const out = new Set<string>();
  for (const [st, n] of counts) if (!st.startsWith('1st-edition') && cards.length >= 10 && n >= cards.length * 0.5) out.add(st);
  return out;
}
