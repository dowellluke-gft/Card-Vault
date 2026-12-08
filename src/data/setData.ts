// Loads one set's full card list + prices on demand, and caches it on this device.
import { cacheGet, cacheSet } from './cache';
import { mapPool } from './http';
import { fillMissingPrices } from './pokemontcg';
import { buildSlots, sortSlots } from './buildSlots';
import { ensureJumboSlot, isJumboSlot } from '../lib/jumbo';
import { applyCardArt } from './images';
import { logoImage, td, withTcgplayerImages } from './tcgdex';
import { fillFromTcgplayer, priceByProductId } from './tcgplayerPrices';
import type { SetData, SetSummary, Slot } from './types';
import { ERA_EXTRAS, NO_ERA_EXTRAS, SUBSETS, type Subset } from './subsets';
import { SET_PROMOS, type SetPromoList } from './setPromos';
import { HttpError } from './http';

/**
 * Bump whenever the *composition* of a set's pockets changes (promo lists, fixed variants,
 * subsets, era-extras exclusions, jumbo splits, guide-driven groups, etc.). Matching schema is
 * what lets IndexedDB keep serving a cached set; forgetting to bump leaves browsers on the old
 * pocket list until a manual refresh or the daily price update.
 */
export const SET_SCHEMA = 16;
const key = (id: string) => `set:${id}`;

export type Progress = (done: number, total: number, label: string) => void;

export async function getCachedSet(id: string): Promise<SetData | undefined> {
  const s = await cacheGet<SetData>(key(id));
  if (!s || s.schema !== SET_SCHEMA) return undefined;
  applyCardArt(s.slots);
  // Prefer jumbo TCGplayer photos (they already carry the OVERSIZE CARD watermark).
  withTcgplayerImages(s.slots);
  return s;
}

/** A saved copy from an older app version — used only when a fresh download fails (e.g. the card database is down). */
export async function getAnyCachedSet(id: string): Promise<SetData | undefined> {
  const s = await cacheGet<SetData>(key(id));
  if (s) applyCardArt(s.slots);
  return s;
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
  slots = ensureJumboSlot(slots);
  if (!isPromoSet) slots = addMissingReverseHolos(slots);
  // Known scans and stand-in frames first, so a slow card API is not required to show a picture.
  applyCardArt(slots, { pending: false });
  // Prices are matched by card number, so each part is gap-filled against its own set.
  // Gaps are filled from TCGplayer's own daily data first, then pokemontcg.io (which can lag).
  await fillFromTcgplayer(set.id, slots);
  await fillMissingPrices(set.id, set.name, slots, set.cardCount?.total ?? briefs.length);
  withTcgplayerImages(slots);
  applyCardArt(slots);
  if (subset) {
    slots = slots.map((sl) =>
      sl.subset
        ? sl
        : { ...sl, subset: subset.name, localId: /^\d+$/.test(sl.localId) ? `${subset.code}${sl.localId}` : sl.localId },
    );
    // Put the subset in the order a binder guide uses, from the database number in the card's id (so cards kept
    // from an earlier download are renumbered too).
    if (subset.renumber) {
      const map = subset.renumber;
      slots = slots.map((sl) => {
        const n = map[sl.cardId.slice(sl.cardId.lastIndexOf('-') + 1)];
        return sl.subset === subset.name && n ? { ...sl, localId: `${subset.code}${n}` } : sl;
      });
    }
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
  const partMeta: { name: string; optional?: boolean }[] = [];
  for (const sub of subsets) {
    try {
      parts.push(await loadPart(sub.id, false, previous, tick, sub));
      partMeta.push({ name: sub.name });
    } catch {
      /* a subset that can't load shouldn't block the main set; it comes back on the next refresh */
    }
  }
  // The era's basic energies, as an optional group (off unless you tick it under "Back of binder").
  const era = ERA_EXTRAS[main.set.serie?.id ?? ''];
  if (era && era.id !== summary.id && !isPromoSet && !NO_ERA_EXTRAS.has(summary.id)) {
    try {
      parts.push(await loadPart(era.id, false, previous, tick, era));
      partMeta.push({ name: era.name, optional: true });
    } catch {
      /* optional — try again next refresh */
    }
  }
  onProgress?.(done, Math.max(total, done), 'Adding this set’s promos…');
  const promoSlots = await loadSetPromos(summary.id, previous);
  onProgress?.(done, Math.max(total, done), 'Sorting…');
  const slots = sortSlots(applyCardArt([...parts.flatMap((p) => p.slots), ...promoSlots]), isPromoSet);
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
    // Optional extras (basic energies) aren't counted in the set's card total.
    total: parts.filter((_, i) => !partMeta[i - 1]?.optional).reduce((a, p) => a + (p.set.cardCount?.total ?? p.set.cards?.length ?? 0), 0),
    official: set.cardCount?.official ?? set.cards?.length ?? 0,
    subsets: parts.slice(1).map((p, i) => ({ ...partMeta[i], count: p.set.cards?.length ?? 0 })),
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
  const parts = await mapPool(list.promos, 4, async (p, i): Promise<Slot[]> => {
    const tag = (sl: Slot): Slot => ({
      ...sl,
      promo: true,
      section: 3,
      addedFrom: list.fromSet,
      promoSource: p.source,
      promoGroup: list.jumboGroup && isJumboSlot(sl) ? list.jumboGroup : list.group,
      listOrder: i,
    });
    if (p.fixed) {
      const slot = tag({
        key: `${p.cardId}|fixed`,
        cardId: p.cardId,
        localId: p.number,
        name: p.name,
        rarity: 'Variant',
        variantKey: 'fixed',
        variantLabel: p.fixed.label,
        image: p.fixed.image,
        price: null,
        promo: true,
        sort: 0,
      });
      if (p.fixed.tcgplayerId) {
        slot.tcgplayerProductId = p.fixed.tcgplayerId;
        const hit = await priceByProductId(['30th', 'mee', 'me01', 'me02', 'me03', 'me04', 'me05'], p.fixed.tcgplayerId);
        if (hit) Object.assign(slot, { price: hit.price, priceSource: 'tcgplayer' as const, priceDate: hit.date });
      }
      return applyCardArt([slot]);
    }
    try {
      const card = await td.card(p.cardId);
      // ensureJumboSlot then re-tag so synthesized jumbo pockets land in Jumbo promos.
      const built = ensureJumboSlot(buildSlots(card, true)).map(tag);
      applyCardArt(built, { pending: false });
      await fillFromTcgplayer(card.set?.id ?? promoSetId(p.cardId), built);
      await fillMissingPrices(card.set?.id ?? '', card.set?.name ?? list.fromSet, built);
      withTcgplayerImages(built);
      return applyCardArt(built);
    } catch (e) {
      // Temporary failure: keep what we had last time.
      const prev = previous?.slots.filter((x) => x.cardId === p.cardId);
      if (!(e instanceof HttpError && e.status === 404) && prev?.length) return prev;
      const placeholder = [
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
      // Not in the card database yet — TCGplayer may already list it (price + product photo).
      await fillFromTcgplayer(promoSetId(p.cardId), placeholder);
      return applyCardArt(withTcgplayerImages(placeholder));
    }
  });
  return parts.flat();
}

/** "mep-111" -> "mep" */
const promoSetId = (cardId: string) => cardId.replace(/-[^-]+$/, '');

/**
 * The database sometimes lists a brand-new card without its reverse holo (it learns printings from price
 * listings). When at least 90% of a set's cards of the same rarity have a reverse holo, give the few without
 * one a reverse holo pocket too.
 */
function addMissingReverseHolos(slots: Slot[]): Slot[] {
  const byCard = new Map<string, Slot[]>();
  for (const s of slots) if (!s.promo) byCard.set(s.cardId, [...(byCard.get(s.cardId) ?? []), s]);
  const stats = new Map<string, { cards: number; withReverse: number }>();
  for (const list of byCard.values()) {
    const r = list[0].rarity;
    const st = stats.get(r) ?? { cards: 0, withReverse: 0 };
    st.cards++;
    if (list.some((s) => s.variantKey === 'reverse')) st.withReverse++;
    stats.set(r, st);
  }
  const extra: Slot[] = [];
  for (const list of byCard.values()) {
    const st = stats.get(list[0].rarity)!;
    if (list.some((s) => s.variantKey.startsWith('reverse')) || st.cards < 5 || st.withReverse / st.cards < 0.9) continue;
    const base = list.find((s) => s.variantKey === 'normal' || s.variantKey === 'holo') ?? list[0];
    extra.push({
      ...base,
      key: `${base.cardId}|reverse`,
      variantKey: 'reverse',
      variantLabel: 'Reverse Holo',
      price: null,
      priceSource: undefined,
      priceDate: undefined,
      tcgplayerProductId: undefined,
      section: 1,
      sort: 12,
      inferred: true,
    });
  }
  return extra.length ? [...slots, ...extra] : slots;
}
