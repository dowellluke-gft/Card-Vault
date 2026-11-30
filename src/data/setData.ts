// Loads one set's full card list + prices on demand, and caches it on this device.
import { cacheGet, cacheSet } from './cache';
import { mapPool } from './http';
import { fillMissingPrices } from './pokemontcg';
import { buildSlots, sortSlots } from './buildSlots';
import { logoImage, td } from './tcgdex';
import type { SetData, SetSummary, Slot } from './types';
import { SUBSETS, type Subset } from './subsets';
import { SET_PROMOS, type SetPromoList } from './setPromos';
import { loadCachedCatalog } from './catalog';
import { HttpError } from './http';

export const SET_SCHEMA = 7;
const key = (id: string) => `set:${id}`;

export type Progress = (done: number, total: number, label: string) => void;

export async function getCachedSet(id: string): Promise<SetData | undefined> {
  const s = await cacheGet<SetData>(key(id));
  return s && s.schema === SET_SCHEMA ? s : undefined;
}

interface PartResult {
  set: Awaited<ReturnType<typeof td.set>>;
  slots: Slot[];
  failedIds: string[];
  setWide: Set<string>;
}

/** Downloads one TCGdex set's cards and turns them into slots (with its own price gap-filling). */
async function loadPart(
  setId: string,
  isPromoSet: boolean,
  previous: SetData | undefined,
  progress: (done: number) => void,
  subset?: Subset,
): Promise<PartResult> {
  const set = await td.set(setId);
  const briefs = set.cards ?? [];
  const failedIds: string[] = [];
  const reused = new Map<string, Slot[]>();
  const cards = await mapPool(
    briefs,
    8,
    async (b) => {
      try {
        return await td.card(b.id);
      } catch {
        // On a refresh, a card that fails to download keeps its previously saved details and price.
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
    () => progress(1),
  );
  const setWide = setWideStamps(cards.filter((c): c is NonNullable<typeof c> => !!c));
  let slots = cards.flatMap((c, i) => (c ? buildSlots(c, isPromoSet, setWide) : reused.get(briefs[i].id) ?? []));
  // Prices are matched by card number, so each part is gap-filled against its own set.
  await fillMissingPrices(set.id, set.name, slots);
  if (subset) {
    slots = slots.map((sl) =>
      sl.subset
        ? sl
        : { ...sl, subset: subset.name, localId: /^\d+$/.test(sl.localId) ? `${subset.code}${sl.localId}` : sl.localId },
    );
  }
  return { set, slots, failedIds, setWide };
}

/** Downloads (or re-downloads) a set's cards, variants and prices — including subsets that belong with it. */
export async function fetchSet(summary: Pick<SetSummary, 'id' | 'name' | 'isPromoSet'>, onProgress?: Progress): Promise<SetData> {
  onProgress?.(0, 1, 'Loading card list…');
  const previous = await getCachedSet(summary.id);
  const subsets = SUBSETS[summary.id] ?? [];
  const isPromoSet = summary.isPromoSet;
  let done = 0;
  let total = 0;
  const sizes = await Promise.all([summary.id, ...subsets.map((s) => s.id)].map((id) => td.set(id).then((x) => x.cards?.length ?? 0).catch(() => 0)));
  total = sizes.reduce((a, b) => a + b, 0);
  const tick = (n: number) => {
    done += n;
    onProgress?.(done, Math.max(total, done), `Loading cards ${done} of ${Math.max(total, done)}…`);
  };
  const main = await loadPart(summary.id, isPromoSet, previous, tick);
  const parts = [main];
  for (const sub of subsets) {
    try {
      parts.push(await loadPart(sub.id, false, previous, tick, sub));
    } catch {
      /* a subset that can't load shouldn't block the main set; it comes back on the next refresh */
    }
  }
  onProgress?.(done, Math.max(total, done), 'Adding this set’s promos…');
  const promoSlots = await loadSetPromos(summary.id, previous);
  onProgress?.(done, Math.max(total, done), 'Sorting…');
  const slots = sortSlots([...parts.flatMap((p) => p.slots), ...promoSlots], isPromoSet);
  const failedIds = parts.flatMap((p) => p.failedIds);
  const stamps = new Set(parts.flatMap((p) => [...p.setWide]));
  const dates = slots.map((s) => s.priceDate).filter(Boolean) as string[];
  const set = main.set;
  const data: SetData = {
    id: set.id,
    name: set.name,
    seriesName: set.serie?.name ?? '',
    releaseDate: set.releaseDate,
    logo: logoImage(set.logo),
    total: parts.reduce((a, p) => a + (p.set.cardCount?.total ?? p.set.cards?.length ?? 0), 0),
    official: set.cardCount?.official ?? set.cards?.length ?? 0,
    subsets: parts.slice(1).map((p, i) => ({ name: subsets[i].name, count: p.set.cards?.length ?? 0 })),
    isPromoSet,
    slots,
    cardsFetchedAt: Date.now(),
    pricesFetchedAt: Date.now(),
    pricesUpdatedAt: dates.sort().at(-1),
    incompleteCards: failedIds.length || undefined,
    incompleteIds: failedIds.length ? failedIds : undefined,
    setWideStamps: stamps.size ? [...stamps] : undefined,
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

/**
 * Black Star promos that belong with this set (see setPromos.ts). Cards the database doesn't have yet get a
 * placeholder slot with their number and name; they turn into the real card once the database adds it.
 */
async function loadSetPromos(setId: string, previous: SetData | undefined): Promise<Slot[]> {
  const out: Slot[] = [];
  for (const list of SET_PROMOS[setId] ?? []) out.push(...(await loadPromoList(list, previous)));
  return out;
}

async function loadPromoList(list: SetPromoList, previous: SetData | undefined): Promise<Slot[]> {
  // Promos without a known database id: find their set by name (once a database adds it) and match by Pokémon name.
  let byName: Map<string, string> | null = null;
  if (list.findSetByName) {
    try {
      const cat = await loadCachedCatalog();
      const found = cat?.sets.find((x) => list.findSetByName!.test(x.name));
      if (found) {
        const set = await td.set(found.id);
        byName = new Map();
        for (const c of set.cards ?? []) if (!byName.has(c.name.toLowerCase())) byName.set(c.name.toLowerCase(), c.id);
      }
    } catch {
      byName = null;
    }
  }
  const parts = await mapPool(list.promos, 4, async (p): Promise<Slot[]> => {
    const tag = (sl: Slot): Slot => ({ ...sl, promo: true, section: 3, addedFrom: list.fromSet, promoSource: p.source });
    const sourceId = list.findSetByName ? byName?.get(p.name.toLowerCase()) : p.cardId;
    try {
      if (!sourceId) throw new HttpError(404, p.cardId);
      const card = await td.card(sourceId);
      let built = buildSlots(card, true).map(tag);
      // Keep our own stable id for name-matched promos so your marks stay put.
      if (sourceId !== p.cardId) built = built.map((b) => ({ ...b, cardId: p.cardId, key: `${p.cardId}|${b.variantKey}` }));
      await fillMissingPrices(card.set?.id ?? '', card.set?.name ?? list.fromSet, built);
      return built;
    } catch (e) {
      // Temporary failure: keep what we had last time.
      const prev = previous?.slots.filter((x) => x.cardId === p.cardId);
      if (!(e instanceof HttpError && e.status === 404) && prev?.length) return prev;
      return [
        tag({
          key: `${p.cardId}|pending`,
          cardId: p.cardId,
          localId: p.number,
          name: p.name,
          rarity: 'Promo',
          variantKey: 'pending',
          variantLabel: p.label ?? 'Promo',
          price: null,
          promo: true,
          sort: 0,
          placeholder: true,
        }),
      ];
    }
  });
  return parts.flat();
}
