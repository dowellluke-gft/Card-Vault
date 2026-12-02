// Nightly job: collects every set's sealed products and single-card prices (booster boxes, ETBs, bundles, collections, tins…) with
// TCGplayer market prices from TCGCSV (a free daily copy of TCGplayer's catalog), and writes them as static
// files the app loads: public/data/sealed/<setId>.json and public/data/sealed/index.json.
//
// Run: node scripts/build-sealed.mjs   (needs Node 20+). Never fails the site build: on errors it writes nothing.
import { mkdir, writeFile } from 'node:fs/promises';

const TCGDEX = 'https://api.tcgdex.net/v2/en';
const TCGCSV = 'https://tcgcsv.com/tcgplayer/3'; // 3 = Pokémon (English)
const OUT = new URL('../public/data/sealed/', import.meta.url);
// Single-card TCGplayer prices, used by the app to fill cards the card databases have no price for.
const PRICES_OUT = new URL('../public/data/prices/', import.meta.url);

// Sets whose TCGplayer listing is named too differently to match automatically: TCGdex set id -> TCGplayer group id.
const GROUP_IDS = {
  sv01: 22873, 'sv03.5': 23237, sve: 24382, mee: 24461, sm1: 1863, ecard1: 1375, ex1: 1393, ex4: 1377, ex5: 1416,
  ex8: 1404, ex16: 1383, ru1: 1433, bog: 1455, '30th-c': 24837, cel25cc: 2931,
  // promo series
  basep: 1418, np: 1423, dpp: 1421, hgssp: 1453, bwp: 1407, xyp: 1451, smp: 1861, swshp: 2545, svp: 22872, mep: 24451,
};
// Subsets are merged into their main set in the app, so their sealed products are too.
const SUBSET_PARENT = {
  '30th-c': '30th', cel25cc: 'cel25', swsh9tg: 'swsh9', swsh10tg: 'swsh10', swsh11tg: 'swsh11', swsh12tg: 'swsh12',
  'swsh12.5gg': 'swsh12.5', sma: 'sm115', 'swsh4.5sv': 'swsh4.5', exu: 'ex10', rc: 'bw11',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, tries = 5) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'card-vault-sealed-sync/1.0', Accept: 'application/json' } });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
      throw new Error(`${res.status}`);
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await sleep(800 * 2 ** i);
    }
  }
}
async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  }));
  return out;
}

const norm = (s) =>
  s.toLowerCase().replace(/^[a-z0-9]+:\s*/i, '').replace(/&/g, 'and').replace(/pok[eé]mon/g, 'pokemon').replace(/[^a-z0-9]/g, '');
const day = (d) => (d ? new Date(d.slice(0, 10)).getTime() / 864e5 : NaN);

/** A product is sealed when it isn't a single card (cards carry a rarity / card number). */
const isSealed = (p) => !(p.extendedData ?? []).some((e) => e.name === 'Rarity' || e.name === 'Number');

async function main() {
  const [groupsRes, seriesList] = await Promise.all([get(`${TCGCSV}/groups`), get(`${TCGDEX}/series`)]);
  const groups = groupsRes.results;
  const series = await pool(seriesList.filter((s) => s.id !== 'tcgp'), 4, (s) => get(`${TCGDEX}/series/${s.id}`));
  const setIds = series.flatMap((s) => s.sets.map((x) => x.id));
  const sets = (await pool(setIds, 6, (id) => get(`${TCGDEX}/sets/${encodeURIComponent(id)}`))).filter(Boolean);

  // Match each set to TCGplayer group(s): same name (ignoring "SV:"-style prefixes), else unique same-day release
  // whose name contains ours.
  const groupFor = new Map();
  const used = new Set();
  for (const s of sets) {
    const pinned = groups.find((x) => x.groupId === GROUP_IDS[s.id]);
    if (pinned) {
      groupFor.set(s.id, pinned);
      used.add(pinned.groupId);
    }
  }
  for (const s of sets) {
    if (groupFor.has(s.id)) continue;
    const target = norm(s.name);
    let g = groups.filter((x) => norm(x.name) === target);
    if (g.length > 1) g = g.filter((x) => Math.abs(day(x.publishedOn) - day(s.releaseDate)) < 45);
    if (g.length !== 1) {
      const sameDay = groups.filter((x) => Math.abs(day(x.publishedOn) - day(s.releaseDate)) <= 3 && norm(x.name).includes(target));
      g = sameDay.length === 1 ? sameDay : [];
    }
    if (g.length === 1 && !used.has(g[0].groupId)) {
      groupFor.set(s.id, g[0]);
      used.add(g[0].groupId);
    }
  }

  const index = { updatedAt: new Date().toISOString(), source: 'TCGplayer via TCGCSV', sets: {} };
  const bySet = new Map();
  const cardPrices = new Map();
  await pool([...groupFor], 4, async ([setId, g]) => {
    const [products, prices] = await Promise.all([get(`${TCGCSV}/${g.groupId}/products`), get(`${TCGCSV}/${g.groupId}/prices`)]);
    if (!products) return;
    const priceOf = new Map();
    const bySubType = new Map();
    for (const p of prices?.results ?? []) {
      const val = p.marketPrice ?? p.midPrice;
      if (val == null) continue;
      priceOf.set(p.productId, val);
      bySubType.set(p.productId, { ...(bySubType.get(p.productId) ?? {}), [p.subTypeName]: val });
    }
    // Single cards, keyed by card number without leading zeros or "/total" (e.g. "55", "tg1", "sv12").
    const cards = {};
    for (const p of products.results) {
      if (isSealed(p)) continue;
      const number = (p.extendedData ?? []).find((e) => e.name === 'Number')?.value ?? '';
      const key = number.split('/')[0].trim().replace(/^([a-z]*)0+(?=\d)/i, '$1').toLowerCase();
      if (!key) continue;
      (cards[key] ??= []).push({ id: p.productId, name: p.name, prices: bySubType.get(p.productId) ?? {} });
    }
    cardPrices.set(setId, cards);
    const sealed = products.results.filter(isSealed).map((p) => ({
      id: p.productId,
      name: p.name,
      price: priceOf.get(p.productId) ?? null,
      image: p.imageUrl || undefined,
      url: p.url || undefined,
    }));
    const home = SUBSET_PARENT[setId] ?? setId;
    bySet.set(home, [...(bySet.get(home) ?? []), ...sealed.map((x) => ({ ...x, group: g.name }))]);
  });

  await mkdir(OUT, { recursive: true });
  for (const [setId, products] of bySet) {
    if (!products.length) continue;
    products.sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
    index.sets[setId] = { count: products.length };
    await writeFile(new URL(`${encodeURIComponent(setId)}.json`, OUT), JSON.stringify({ setId, updatedAt: index.updatedAt, products }));
  }
  await writeFile(new URL('index.json', OUT), JSON.stringify(index));
  await mkdir(PRICES_OUT, { recursive: true });
  for (const [setId, cards] of cardPrices) {
    await writeFile(new URL(`${encodeURIComponent(setId)}.json`, PRICES_OUT), JSON.stringify({ setId, updatedAt: index.updatedAt, cards }));
  }
  await writeFile(new URL('index.json', PRICES_OUT), JSON.stringify({ updatedAt: index.updatedAt, sets: [...cardPrices.keys()] }));
  const unmatched = sets.filter((s) => !groupFor.has(s.id)).map((s) => `${s.id} (${s.name})`);
  console.log(`Card prices: ${cardPrices.size} sets, ${[...cardPrices.values()].reduce((a, c) => a + Object.values(c).flat().length, 0)} cards.`);
  console.log(`Sealed products: ${Object.keys(index.sets).length} sets, ${[...bySet.values()].reduce((a, p) => a + p.length, 0)} products.`);
  console.log(`Sets without a TCGplayer match (${unmatched.length}): ${unmatched.join(', ')}`);
}

// If a data source is down, republish the last good data from the live site rather than publishing none.
const LIVE = process.env.CARD_VAULT_SITE ?? 'https://dowellluke-gft.github.io/Card-Vault/';
async function keepLastPublished(dir, url) {
  const index = await get(`${url}index.json`, 2);
  if (!index) throw new Error(`no earlier data at ${url}`);
  await mkdir(dir, { recursive: true });
  await writeFile(new URL('index.json', dir), JSON.stringify(index));
  const ids = Array.isArray(index.sets) ? index.sets : Object.keys(index.sets ?? {});
  let n = 0;
  await pool(ids, 6, async (id) => {
    const data = await get(`${url}${encodeURIComponent(id)}.json`, 2).catch(() => null);
    if (data) {
      await writeFile(new URL(`${encodeURIComponent(id)}.json`, dir), JSON.stringify(data));
      n++;
    }
  });
  return n;
}

main().catch(async (e) => {
  console.error('Sealed product / price data was not updated:', e.message);
  for (const [dir, path] of [[OUT, 'data/sealed/'], [PRICES_OUT, 'data/prices/']]) {
    try {
      const n = await keepLastPublished(dir, `${LIVE}${path}`);
      console.log(`Kept the last published ${path} (${n} sets).`);
    } catch (err) {
      console.error(`Couldn't keep the last published ${path}:`, err.message);
    }
  }
  process.exitCode = 0; // never break the site build
});
