// The library of every set, grouped by era (series). Loaded up front and refreshed daily so
// newly released sets show up automatically.
import { cacheGet, cacheSet } from './cache';
import { mapPool } from './http';
import { EXCLUDED_SERIES, logoImage, td } from './tcgdex';
import type { Catalog, SeriesSummary, SetSummary } from './types';

const KEY = 'catalog:v1';
const RELEASE_KEY = 'catalog:releaseDates:v1';
const MAX_AGE = 24 * 60 * 60 * 1000;

const isPromoName = (name: string, id: string) => /promo/i.test(name) || id === 'wp' || /^P-/i.test(id);

export async function loadCachedCatalog(): Promise<Catalog | undefined> {
  return cacheGet<Catalog>(KEY);
}

export function catalogIsStale(c: Catalog | undefined) {
  return !c || Date.now() - c.fetchedAt > MAX_AGE;
}

export async function fetchCatalog(): Promise<Catalog> {
  const list = (await td.seriesList()).filter((s) => !EXCLUDED_SERIES.has(s.id));
  const details = await mapPool(list, 6, (s) => td.series(s.id));
  const releaseDates = (await cacheGet<Record<string, string>>(RELEASE_KEY)) ?? {};
  const series: SeriesSummary[] = [];
  const sets: SetSummary[] = [];
  let order = 0;
  details.forEach((d, i) => {
    series.push({ id: d.id, name: d.name, logo: logoImage(d.logo), order: i });
    for (const s of d.sets) {
      sets.push({
        id: s.id,
        name: s.name,
        seriesId: d.id,
        seriesName: d.name,
        order: order++,
        logo: logoImage(s.logo),
        symbol: logoImage(s.symbol),
        total: s.cardCount?.total ?? 0,
        official: s.cardCount?.official ?? 0,
        releaseDate: releaseDates[s.id],
        isPromoSet: isPromoName(s.name, s.id),
      });
    }
  });
  const catalog: Catalog = { fetchedAt: Date.now(), series, sets };
  await cacheSet(KEY, catalog);
  return catalog;
}

/**
 * Release dates aren't in the series listing, so fetch them quietly in the background (once per set,
 * remembered forever) to show the year on each set tile.
 */
export async function fillReleaseDates(catalog: Catalog, onUpdate: (c: Catalog) => void) {
  const known = (await cacheGet<Record<string, string>>(RELEASE_KEY)) ?? {};
  const todo = catalog.sets.filter((s) => !known[s.id]);
  if (!todo.length) return;
  let pending = 0;
  await mapPool(todo, 4, async (s) => {
    try {
      const full = await td.set(s.id);
      if (full.releaseDate) known[s.id] = full.releaseDate;
    } catch {
      /* skip */
    }
    if (++pending % 20 === 0 || pending === todo.length) {
      await cacheSet(RELEASE_KEY, known);
      const next: Catalog = { ...catalog, sets: catalog.sets.map((x) => ({ ...x, releaseDate: known[x.id] ?? x.releaseDate })) };
      await cacheSet(KEY, next);
      onUpdate(next);
    }
  });
}
