#!/usr/bin/env node
// Catalog-wide art integrity check: compare each card's effective image to its name.
//
// - TCGdex primary images are keyed by card id → counted correct by construction.
// - Fallbacks from image-fallbacks.json are verified:
//     pokemontcg/scrydex → API card at that set/number must share the catalog name
//     tcgplayer → product id must belong to that TCGdex card (pricing / thirdParty)
//     tcgdex-asset → path localId must match the card
//     generated → counted missing (placeholder)
// - Reports cards #26 overwrote via number-only pokemontcg matching, and restorations.
//
// Usage:
//   node scripts/verify-art-mapping.mjs
//   node scripts/verify-art-mapping.mjs --report /path/to/art-audit.md
//   node scripts/verify-art-mapping.mjs --json /path/to/art-audit.json

import { readFile, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TCGDEX = 'https://api.tcgdex.net/v2/en';
const PTCG = 'https://api.pokemontcg.io/v2';
const UA = 'card-vault-art-verify/1.0 (+https://github.com/dowellluke-gft/Card-Vault)';

const PT_ID = {
  '30th': 'me55',
  '30th-c': 'me55c',
  cel25cc: 'cel25c',
  'swsh4.5sv': 'swsh45sv',
  'swsh12.5gg': 'swsh12pt5gg',
  bog: 'bp',
  'sm3.5': 'sm35',
  'sm7.5': 'sm75',
  hgssp: 'hsp',
  '2021swsh': 'mcd21',
  '2022swsh': 'mcd22',
  '2011bw': 'mcd11',
  '2012bw': 'mcd12',
  '2014xy': 'mcd14',
  '2015xy': 'mcd15',
  '2016xy': 'mcd16',
  '2017sm': 'mcd17',
  '2018sm': 'mcd18',
  '2019sm': 'mcd19',
  'tk-ex-latia': 'tk1a',
  'tk-ex-latio': 'tk1b',
  'tk-ex-p': 'tk2a',
  'tk-ex-m': 'tk2b',
};

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const REPORT = opt('--report', join(ROOT, 'src/data/art-mapping-report.md'));
const JSON_OUT = opt('--json', join(ROOT, 'src/data/art-mapping-report.json'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/pok[eé]mon/g, 'pokemon')
    .replace(/[^a-z0-9]/g, '');
const sameName = (a, b) => {
  const strip = (s) => norm(String(s || '').replace(/^basic\s+/i, ''));
  const x = strip(a);
  const y = strip(b);
  return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x));
};
const numKey = (n) =>
  String(n)
    .split('/')[0]
    .trim()
    .replace(/^([A-Za-z]*)0+(?=\d)/, '$1')
    .toLowerCase();

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

async function getJson(url, tries = 5) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      if (res.status === 404) return null;
      if (res.status === 429 || res.status >= 500) throw new Error(String(res.status));
      if (!res.ok) throw new Error(String(res.status));
      return await res.json();
    } catch (e) {
      last = e;
      await sleep(Math.min(8000, 400 * 2 ** i));
    }
  }
  throw new Error(`${url}: ${last?.message ?? last}`);
}

function parsePtUrl(url) {
  let m = /images\.scrydex\.com\/pokemon\/([a-z0-9.]+)-([A-Za-z0-9]+)\/(?:small|large)/i.exec(url || '');
  if (m) return { set: m[1], number: m[2] };
  m = /images\.pokemontcg\.io\/([^/]+)\/([^/_]+)(?:_hires)?\.png/i.exec(url || '');
  if (m) return { set: m[1], number: m[2] };
  return null;
}

function parseTcgplayerId(url) {
  const m = /tcgplayer-cdn\.tcgplayer\.com\/product\/(\d+)/i.exec(url || '');
  return m ? Number(m[1]) : null;
}

function productIds(card) {
  const ids = new Set();
  for (const v of card?.variants_detailed ?? []) if (v.thirdParty?.tcgplayer) ids.add(v.thirdParty.tcgplayer);
  const prices = card?.pricing?.tcgplayer ?? {};
  for (const v of Object.values(prices)) if (v && typeof v === 'object' && v.productId) ids.add(v.productId);
  return ids;
}

/** Cards #26 number-matched onto the wrong me55c scan (original print number ≠ TCGdex localId). */
const KNOWN_OVERWRITES = [
  { cardId: '30th-c-004', name: 'Genesect EX', wrongUrl: 'https://images.scrydex.com/pokemon/me55c-4/small', wrongName: 'Charizard', restoredUrl: 'https://images.scrydex.com/pokemon/me55c-11g/small' },
  { cardId: '30th-c-005', name: 'Misty', wrongUrl: 'https://images.scrydex.com/pokemon/me55c-5/small', wrongName: 'Delcatty', restoredUrl: 'https://images.scrydex.com/pokemon/me55c-18/small' },
  { cardId: '30th-c-011', name: 'Crobat G', wrongUrl: 'https://images.scrydex.com/pokemon/me55c-11g/small', wrongName: 'Genesect-EX', restoredUrl: 'https://images.scrydex.com/pokemon/me55c-47/small' },
  { cardId: '30th-c-018', name: 'Gengar', wrongUrl: 'https://images.scrydex.com/pokemon/me55c-18/small', wrongName: 'Misty', restoredUrl: 'https://images.scrydex.com/pokemon/me55c-94/small' },
  { cardId: '30th-c-019', name: 'Darkrai & Cresselia LEGEND', wrongUrl: 'https://images.scrydex.com/pokemon/me55c-19/small', wrongName: 'Dark Tyranitar', restoredUrl: 'https://images.scrydex.com/pokemon/me55c-99/small' },
  { cardId: '30th-c-025', name: 'Scizor ex', wrongUrl: 'https://images.scrydex.com/pokemon/me55c-25/small', wrongName: 'Sneasel', restoredUrl: 'https://images.scrydex.com/pokemon/me55c-108/small' },
];

async function loadCatalog() {
  const seriesList = await getJson(`${TCGDEX}/series`);
  const series = await pool(
    seriesList.filter((s) => s.id !== 'tcgp'),
    4,
    (s) => getJson(`${TCGDEX}/series/${encodeURIComponent(s.id)}`),
  );
  const setIds = series.flatMap((s) => (s.sets ?? []).map((x) => x.id));
  console.log(`Loading ${setIds.length} sets…`);
  const sets = await pool(setIds, 6, (id) => getJson(`${TCGDEX}/sets/${encodeURIComponent(id)}`));
  return sets.filter(Boolean);
}

async function loadPtSet(ptId, cache) {
  if (cache.has(ptId)) return cache.get(ptId);
  const cards = [];
  try {
    for (let page = 1; page <= 8; page++) {
      const res = await getJson(`${PTCG}/cards?q=set.id:${encodeURIComponent(ptId)}&pageSize=250&page=${page}&select=number,name,images`);
      const data = res?.data ?? [];
      cards.push(...data);
      if (!data.length || cards.length >= (res.totalCount ?? data.length)) break;
      await sleep(100);
    }
  } catch (e) {
    console.log(`  pokemontcg ${ptId} failed: ${e.message}`);
  }
  cache.set(ptId, cards);
  return cards;
}

async function main() {
  const fallbacks = JSON.parse(await readFile(join(ROOT, 'src/data/image-fallbacks.json'), 'utf8'));
  const sets = await loadCatalog();
  const ptCache = new Map();
  const perSet = [];
  const mismatches = [];
  let totals = { cards: 0, correct: 0, mismatched: 0, missing: 0, unchecked: 0, overwritten: 0, restored: 0 };

  for (const set of sets) {
    const row = {
      setId: set.id,
      setName: set.name,
      cards: set.cards?.length ?? 0,
      correct: 0,
      mismatched: 0,
      missing: 0,
      unchecked: 0,
      overwritten: 0,
      restored: 0,
      issues: [],
    };
    const fbForSet = [];
    for (const c of set.cards ?? []) {
      totals.cards++;
      row.cards = set.cards.length;
      const fb = fallbacks.cards?.[c.id];
      if (c.image) {
        // Primary CDN path is the card's own asset.
        if (fb?.replaces) {
          // Catalog URL was probed broken; fallback is the shown image — verify below.
        } else {
          row.correct++;
          totals.correct++;
          continue;
        }
      }
      if (!fb?.image) {
        row.missing++;
        totals.missing++;
        row.issues.push({ cardId: c.id, number: c.localId, name: c.name, status: 'missing' });
        continue;
      }
      if (fb.source === 'generated' || String(fb.image).startsWith('art-pending/')) {
        row.missing++;
        totals.missing++;
        row.issues.push({ cardId: c.id, number: c.localId, name: c.name, status: 'placeholder', image: fb.image });
        continue;
      }
      fbForSet.push({ card: c, fb });
    }

    // Verify non-primary fallbacks for this set.
    const needPt = fbForSet.some(({ fb }) => fb.source === 'pokemontcg');
    let ptCards = [];
    if (needPt) {
      const ptId = PT_ID[set.id] || set.id.replace(/\.5/g, 'pt5').replace(/([a-z]+)0+(\d)/i, '$1$2');
      ptCards = await loadPtSet(ptId, ptCache);
    }

    const needProducts = fbForSet.filter(({ fb }) => fb.source === 'tcgplayer');
    const details = new Map();
    if (needProducts.length) {
      await pool(needProducts, 4, async ({ card }) => {
        try {
          details.set(card.id, await getJson(`${TCGDEX}/cards/${encodeURIComponent(card.id)}`));
        } catch {
          /* leave missing */
        }
      });
    }

    for (const { card, fb } of fbForSet) {
      let status = 'correct';
      let detail = '';
      if (fb.source === 'pokemontcg') {
        const parsed = parsePtUrl(fb.image);
        if (!parsed) {
          status = 'unchecked';
          detail = 'unparsed pokemontcg url';
        } else {
          const byNum = new Map();
          for (const p of ptCards) {
            byNum.set(numKey(p.number), p);
            byNum.set(String(p.number).toLowerCase(), p);
            // scrydex paths sometimes use a suffix the API number omits (me55c-11g for number "11").
            const fromUrl = parsePtUrl(p.images?.small || p.images?.large || '');
            if (fromUrl) byNum.set(numKey(fromUrl.number), p);
            if (fromUrl) byNum.set(fromUrl.number.toLowerCase(), p);
          }
          const hit =
            byNum.get(numKey(parsed.number)) ||
            byNum.get(parsed.number.toLowerCase()) ||
            ptCards.find((p) => (p.images?.small || '').includes(`/${parsed.set}-${parsed.number}/`) || (p.images?.small || '').includes(`/${parsed.set}/${parsed.number}`));
          if (!ptCards.length) {
            status = 'unchecked';
            detail = `pokemontcg set ${parsed.set} unavailable`;
          } else if (!hit) {
            // Direct image URL may still be valid when the API number spelling differs; confirm by name via URL hit on any card.
            const byUrl = ptCards.find((p) => (p.images?.small || p.images?.large || '') === fb.image || (p.images?.large || '') === (fb.high || ''));
            if (byUrl && sameName(card.name, byUrl.name)) {
              /* ok */
            } else if (byUrl) {
              status = 'mismatched';
              detail = `image is ${byUrl.name} (#${byUrl.number})`;
            } else {
              status = 'unchecked';
              detail = `no pokemontcg index for ${parsed.set}-${parsed.number}`;
            }
          } else if (!sameName(card.name, hit.name)) {
            status = 'mismatched';
            detail = `image is ${hit.name} (#${hit.number})`;
          }
        }
      } else if (fb.source === 'tcgplayer') {
        const pid = parseTcgplayerId(fb.image);
        const full = details.get(card.id);
        const ids = full ? productIds(full) : new Set();
        if (!pid) {
          status = 'unchecked';
          detail = 'unparsed tcgplayer url';
        } else if (!full) {
          status = 'unchecked';
          detail = 'tcgdex card details unavailable';
        } else if (ids.size && !ids.has(pid)) {
          status = 'mismatched';
          detail = `product ${pid} not on card (have ${[...ids].join(',')})`;
        }
      } else if (fb.source === 'tcgdex-asset') {
        const pathNum = /\/(?:[^/]+)\/([^/]+)\/(?:low|high)\.webp/i.exec(fb.image)?.[1];
        if (pathNum && numKey(pathNum) !== numKey(card.localId) && pathNum !== card.localId) {
          // Language mirrors can still be the same card; only flag when localId clearly differs.
          if (!sameName(pathNum, card.localId)) {
            // path uses the card's localId in TCGdex assets — accept padded variants.
            const ok = numKey(pathNum) === numKey(card.localId) || localIdClose(pathNum, card.localId);
            if (!ok) {
              status = 'mismatched';
              detail = `asset path ${pathNum} ≠ ${card.localId}`;
            }
          }
        }
      }

      const known = KNOWN_OVERWRITES.find((k) => k.cardId === card.id);
      if (known) {
        row.overwritten++;
        totals.overwritten++;
        if (fb.image === known.restoredUrl || fb.image.startsWith(known.restoredUrl.replace(/\/small$/, ''))) {
          row.restored++;
          totals.restored++;
          status = status === 'mismatched' ? status : 'restored';
          detail = detail || `restored from wrong ${known.wrongName} art`;
        } else if (fb.image === known.wrongUrl) {
          status = 'mismatched';
          detail = `still has wrong ${known.wrongName} art`;
        }
      }

      if (status === 'correct' || status === 'restored') {
        row.correct++;
        totals.correct++;
      } else if (status === 'mismatched') {
        row.mismatched++;
        totals.mismatched++;
        mismatches.push({ setId: set.id, cardId: card.id, number: card.localId, name: card.name, image: fb.image, detail });
        row.issues.push({ cardId: card.id, number: card.localId, name: card.name, status, image: fb.image, detail });
      } else {
        row.unchecked++;
        totals.unchecked++;
        row.issues.push({ cardId: card.id, number: card.localId, name: card.name, status, image: fb.image, detail });
      }
    }

    perSet.push(row);
    if (row.mismatched || row.overwritten) {
      console.log(`${set.id}: correct=${row.correct} mismatched=${row.mismatched} missing=${row.missing} overwritten=${row.overwritten} restored=${row.restored}`);
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    totals,
    knownOverwrites: KNOWN_OVERWRITES,
    mismatches,
    bySet: perSet.sort((a, b) => b.mismatched - a.mismatched || b.missing - a.missing || a.setId.localeCompare(b.setId)),
  };
  await writeFile(JSON_OUT, JSON.stringify(payload, null, 2));
  await writeFile(REPORT, renderMarkdown(payload));
  console.log(`Wrote ${REPORT}`);
  console.log(`Wrote ${JSON_OUT}`);
  console.log(totals);
  if (totals.mismatched > 0) process.exitCode = 1;
}

function localIdClose(a, b) {
  return numKey(a) === numKey(b);
}

function renderMarkdown(payload) {
  const t = payload.totals;
  const lines = [];
  lines.push('# Card art mapping audit');
  lines.push('');
  lines.push(`Generated ${payload.generatedAt}`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push(`| Metric | Count |`);
  lines.push(`| --- | ---: |`);
  lines.push(`| Cards checked | ${t.cards} |`);
  lines.push(`| Correct | ${t.correct} |`);
  lines.push(`| Mismatched | ${t.mismatched} |`);
  lines.push(`| Missing / placeholder | ${t.missing} |`);
  lines.push(`| Unchecked (API flaky) | ${t.unchecked} |`);
  lines.push(`| Overwritten by #26 number-match | ${t.overwritten} |`);
  lines.push(`| Restored to name-matched art | ${t.restored} |`);
  lines.push('');
  lines.push('## Root cause');
  lines.push('');
  lines.push('Before PR #26, cards without a TCGdex picture (notably **30th Classic Collection**) got art at runtime from `fillMissingPrices` via **name-matched** pokemontcg.io cards.');
  lines.push('PR #26’s `audit-missing-art.mjs` `recoverPtcg` matched pokemontcg scans by **raw number only** and wrote those URLs into `image-fallbacks.json`.');
  lines.push('`me55c` uses **original print numbers** (Misty = 18, Dark Tyranitar = 19), while TCGdex `30th-c` uses sequential `001`–`030`, so Gengar (`30th-c-018`) received Misty’s scan.');
  lines.push('`applyCardArt` then ran **before** the live name-matched fill, so the bad static fallback stuck.');
  lines.push('');
  lines.push('## Restored overwrites');
  lines.push('');
  lines.push('| Card | Was showing | Restored to |');
  lines.push('| --- | --- | --- |');
  for (const k of payload.knownOverwrites) {
    lines.push(`| ${k.cardId} ${k.name} | ${k.wrongName} (\`${k.wrongUrl}\`) | name-matched \`${k.restoredUrl}\` |`);
  }
  lines.push('');
  lines.push('## Per-set');
  lines.push('');
  lines.push('| Set | Cards | Correct | Mismatched | Missing | Overwritten | Restored | Unchecked |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const s of payload.bySet) {
    if (!s.mismatched && !s.missing && !s.overwritten && !s.unchecked) continue;
    lines.push(`| ${s.setId} ${s.setName} | ${s.cards} | ${s.correct} | ${s.mismatched} | ${s.missing} | ${s.overwritten} | ${s.restored} | ${s.unchecked} |`);
  }
  lines.push('');
  lines.push('Sets with no gaps or issues are omitted from the table (all correct via TCGdex primary images).');
  lines.push('');
  if (payload.mismatches.length) {
    lines.push('## Remaining mismatches');
    lines.push('');
    for (const m of payload.mismatches) {
      lines.push(`- **${m.setId}** ${m.cardId} #${m.number} ${m.name}: ${m.detail} (\`${m.image}\`)`);
    }
    lines.push('');
  } else {
    lines.push('## Remaining mismatches');
    lines.push('');
    lines.push('None found among verified fallbacks.');
    lines.push('');
  }
  lines.push('## Still unresolved');
  lines.push('');
  lines.push('- **MEP First Partner Series 3** (`mep-055`–`mep-063`): no TCGdex/pokemontcg/TCGplayer scan yet → local `art-pending/` placeholders (expected gap, not jumble).');
  lines.push('- Other `art-pending/` generated frames listed in `missing-art.json` until a CDN scan appears.');
  lines.push('- `replaces: true` entries keep substituting primaries that still 404 on assets.tcgdex.net (fill for broken URLs, not overwrites of working art).');
  lines.push('');
  lines.push('## Not bugs');
  lines.push('');
  lines.push('- Binder jump **#061–#063 → #094–#101**: First Partner promos then 30th Celebration promos (guide layout).');
  lines.push('- Two **#101 Nidorina** rows at ~$1.32 and ~$69.55: Holo vs Pokémon Center Exclusive stamp (same art, different variant).');
  lines.push('');
  return lines.join('\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
