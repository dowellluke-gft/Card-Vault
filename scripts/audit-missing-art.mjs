// Walks every set, card and sealed product Card Vault knows about and checks that each image URL
// actually resolves. Recovers gaps from TCGdex asset paths (including other languages) and pokemontcg.io,
// then writes a local stand-in for anything still missing.
//
// Usage:
//   node scripts/audit-missing-art.mjs
//   node scripts/audit-missing-art.mjs --set bog --no-write
//   node scripts/audit-missing-art.mjs --report /path/to/missing-art-report.md
//   node scripts/audit-missing-art.mjs --verify
//
// Polite to the CDNs: bounded concurrency, retries with backoff, HEAD first, and a disk cache of
// probe results so a rerun does not repeat successful checks. Requires Node 20+.
// Placeholder frames are drawn with ffmpeg (DejaVu Sans) at the same 600×825 size as TCGdex high.webp.

import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TCGDEX = 'https://api.tcgdex.net/v2/en';
const PTCG = 'https://api.pokemontcg.io/v2';
const LIVE = process.env.CARD_VAULT_SITE ?? 'https://dowellluke-gft.github.io/Card-Vault/';
const UA = 'card-vault-art-audit/1.0 (+https://github.com/dowellluke-gft/Card-Vault)';
const CACHE_PATH = join(tmpdir(), 'card-vault-art-head.json');
const FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const FONT_BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
// TCGdex high.webp and pokemontcg.io hires scans are 600×825. The binder CSS frame is 63:88 and
// object-fit: cover, so a matching pixel size sits in the pocket the same way as every other card.
const CARD_W = 600;
const CARD_H = 825;
const LANGS = ['en', 'fr', 'de', 'es', 'it', 'pt', 'ja', 'zh-tw', 'zh-cn', 'id', 'th', 'ko'];

// Same ids as src/data/pokemontcg.ts, plus sets whose names differ between the two databases.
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
const flag = (name) => args.includes(name);
const ONLY_SET = opt('--set', '');
const NO_WRITE = flag('--no-write');
const VERIFY = flag('--verify');
const REPORT = opt('--report', join(ROOT, 'src/data/missing-art-report.md'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/pok[eé]mon/g, 'pokemon').replace(/[^a-z0-9]/g, '');

let headCache = {};
try {
  headCache = JSON.parse(readFileSync(CACHE_PATH, 'utf8'));
} catch {
  headCache = {};
}
let cacheDirty = 0;
function saveCache() {
  writeFileSync(CACHE_PATH, JSON.stringify(headCache));
  cacheDirty = 0;
}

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
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
      if (res.status === 404) return null;
      if (res.status === 429 || res.status >= 500) throw new Error(String(res.status));
      if (!res.ok) throw new Error(String(res.status));
      return await res.json();
    } catch (e) {
      last = e;
      await sleep(Math.min(8000, 500 * 2 ** i) + Math.random() * 200);
    }
  }
  throw new Error(`${url}: ${last?.message ?? last}`);
}

/** HEAD (or a tiny GET if HEAD is refused). Cached. Does not treat network failure as a 404. */
async function probe(url) {
  if (headCache[url]) return headCache[url];
  let last = { ok: false, status: 0, bytes: 0, type: '' };
  for (let i = 0; i < 4; i++) {
    try {
      let res = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
      if (res.status === 405 || res.status === 501) {
        res = await fetch(url, {
          method: 'GET',
          headers: { 'User-Agent': UA, Range: 'bytes=0-2047' },
          redirect: 'follow',
          signal: AbortSignal.timeout(20000),
        });
      }
      if (res.status === 429 || res.status >= 500) {
        await sleep(Math.min(8000, 600 * 2 ** i));
        continue;
      }
      const type = res.headers.get('content-type') ?? '';
      const bytes = Number(res.headers.get('content-length') || 0);
      const image = /image|webp|png|jpeg|jpg/i.test(type) || (!type && bytes > 800);
      const ok = res.ok && image && (!bytes || bytes > 400);
      last = { ok, status: res.status, bytes, type: type.split(';')[0] };
      break;
    } catch (e) {
      last = { ok: false, status: 0, bytes: 0, type: e.name === 'TimeoutError' ? 'timeout' : 'network' };
      await sleep(Math.min(8000, 600 * 2 ** i));
    }
  }
  if (last.status !== 0) {
    headCache[url] = last;
    if (++cacheDirty >= 250) saveCache();
  }
  return last;
}

function guessPtId(tdId) {
  return tdId.replace(/\.5/g, 'pt5').replace(/([a-z]+)0+(\d)/i, '$1$2');
}

function setIdVariants(id) {
  const out = [id, id.replace(/\./g, ''), id.replace(/\.5/g, 'pt5')];
  return [...new Set(out)];
}

function localIdVariants(local) {
  let decoded = local;
  try {
    decoded = decodeURIComponent(local);
  } catch {
    /* keep */
  }
  const out = [local, decoded];
  const unpadded = decoded.replace(/^([A-Za-z]*)0+(?=\d)/, '$1');
  out.push(unpadded);
  const m = decoded.match(/^([A-Za-z]*)(\d+)$/);
  if (m) out.push(m[1] + m[2].padStart(3, '0'));
  if (decoded !== local) out.push(encodeURIComponent(decoded));
  return [...new Set(out.filter(Boolean))];
}

function tcgdexAsset(lang, serie, setId, localId, quality) {
  return `https://assets.tcgdex.net/${lang}/${serie}/${setId}/${localId}/${quality}.webp`;
}

function variantLabels(card) {
  const list = card?.variants_detailed?.length
    ? card.variants_detailed
    : card?.variants
      ? flagVariants(card.variants)
      : [];
  if (!list.length) return ['Normal'];
  return list.map((v) => {
    const type = v.type === 'reverse' ? 'Reverse Holo' : v.type === 'holo' ? 'Holo' : v.type === 'normal' ? 'Normal' : v.type || 'Normal';
    const extra = [...(v.stamp ?? []), v.foil, v.size && v.size !== 'standard' ? v.size : null].filter(Boolean);
    return [type, ...extra].join(' · ');
  });
}

function flagVariants(f) {
  const out = [];
  if (f.firstEdition) out.push({ type: f.holo ? 'holo' : 'normal', stamp: ['1st-edition'] });
  if (f.normal) out.push({ type: 'normal' });
  if (f.holo) out.push({ type: 'holo' });
  if (f.reverse) out.push({ type: 'reverse' });
  if (f.wPromo) out.push({ type: 'holo', stamp: ['w-promo'] });
  return out;
}

function productIds(card) {
  const ids = new Set();
  for (const v of card?.variants_detailed ?? []) if (v.thirdParty?.tcgplayer) ids.add(v.thirdParty.tcgplayer);
  const prices = card?.pricing?.tcgplayer ?? {};
  for (const v of Object.values(prices)) if (v && typeof v === 'object' && v.productId) ids.add(v.productId);
  return [...ids];
}

function numKey(n) {
  return String(n)
    .split('/')[0]
    .trim()
    .replace(/^([A-Za-z]*)0+(?=\d)/, '$1')
    .toLowerCase();
}

async function loadCatalog() {
  const seriesList = await getJson(`${TCGDEX}/series`);
  const series = await pool(
    seriesList.filter((s) => s.id !== 'tcgp'),
    4,
    (s) => getJson(`${TCGDEX}/series/${encodeURIComponent(s.id)}`),
  );
  const setIds = series.flatMap((s) => (s.sets ?? []).map((x) => x.id));
  const chosen = ONLY_SET ? setIds.filter((id) => id === ONLY_SET) : setIds;
  if (ONLY_SET && !chosen.length) throw new Error(`Unknown set ${ONLY_SET}`);
  console.log(`Loading ${chosen.length} sets…`);
  const sets = await pool(chosen, 6, async (id) => getJson(`${TCGDEX}/sets/${encodeURIComponent(id)}`));
  const cards = [];
  for (const set of sets) {
    if (!set) continue;
    for (const c of set.cards ?? []) {
      const primary = c.image ? `${c.image}/low.webp` : null;
      cards.push({
        kind: 'card',
        setId: set.id,
        setName: set.name,
        serie: set.serie?.id ?? '',
        cardId: c.id,
        number: c.localId,
        name: c.name,
        primary,
        variants: null,
        tried: [],
        resolution: null,
        image: null,
        high: null,
        replaces: false,
        rarity: '',
      });
    }
  }
  console.log(`Cards in catalog: ${cards.length}`);
  return cards;
}

function loadGuideImages() {
  const file = join(ROOT, 'src/data/guides/30th.ts');
  const text = readFileSync(file, 'utf8');
  const chunks = text.split(/cardId:\s*"/).slice(1);
  const out = [];
  for (const ch of chunks) {
    const end = ch.indexOf('cardId:');
    const body = end === -1 ? ch : ch.slice(0, end);
    const cardId = ch.slice(0, ch.indexOf('"'));
    const image = /image:\s*"([^"]+)"/.exec(body)?.[1];
    if (!image) continue;
    out.push({
      kind: 'guide',
      setId: '30th',
      setName: '30th Celebration (printed guide images)',
      serie: 'me',
      cardId,
      number: /number:\s*"([^"]*)"/.exec(body)?.[1] ?? '',
      name: /name:\s*"([^"]*)"/.exec(body)?.[1] ?? cardId,
      variantLabel: /label:\s*"([^"]*)"/.exec(body)?.[1] ?? 'Fixed',
      primary: image,
      tcgplayerId: Number(/tcgplayerId:\s*(\d+)/.exec(body)?.[1] ?? 0) || undefined,
      tried: [],
      resolution: null,
      image: null,
      high: null,
      replaces: false,
      rarity: 'Variant',
    });
  }
  return out;
}

function note(card, source, url, result) {
  card.tried.push({ source, url, status: result.status, ok: result.ok, bytes: result.bytes || undefined });
  if (card.tried.length > 16) card.tried.splice(8, card.tried.length - 16);
}

async function checkPrimaries(cards) {
  const todo = cards.filter((c) => c.primary);
  console.log(`Checking ${todo.length} primary image URLs…`);
  let done = 0;
  await pool(todo, 12, async (c) => {
    const result = await probe(c.primary);
    note(c, 'tcgdex-low', c.primary, result);
    if (result.ok) {
      c.resolution = 'primary';
      c.image = c.primary;
      const high = c.primary.replace('/low.webp', '/high.webp');
      if (high !== c.primary) c.high = high;
    } else if (result.status === 0) {
      c.unchecked = true;
    } else if (c.primary.includes('/low.webp')) {
      const high = c.primary.replace('/low.webp', '/high.webp');
      const hi = await probe(high);
      note(c, 'tcgdex-high', high, hi);
      if (hi.ok) {
        c.resolution = 'tcgdex-asset';
        c.image = high;
        c.high = high;
        c.replaces = true;
      }
    }
    done++;
    if (done % 1000 === 0) console.log(`  primary ${done}/${todo.length}`);
  });
  const flaky = cards.filter((c) => c.unchecked && c.primary);
  if (flaky.length) {
    console.log(`Retrying ${flaky.length} unchecked image URLs…`);
    await pool(flaky, 4, async (c) => {
      const result = await probe(c.primary);
      note(c, 'retry', c.primary, result);
      if (result.ok) {
        c.unchecked = false;
        c.resolution = 'primary';
        c.image = c.primary;
        const high = c.primary.replace('/low.webp', '/high.webp');
        if (high !== c.primary) c.high = high;
      } else if (result.status !== 0) {
        c.unchecked = false;
      }
    });
  }
  const bad = cards.filter((c) => c.resolution !== 'primary' && !c.image);
  console.log(`Primary ok: ${cards.filter((c) => c.resolution === 'primary').length}; needs a fallback: ${bad.length}; unchecked: ${cards.filter((c) => c.unchecked).length}`);
}

async function recoverTcgdex(cards) {
  const gaps = cards.filter((c) => c.kind === 'card' && !c.image && !c.unchecked);
  const bySet = new Map();
  for (const c of gaps) {
    const list = bySet.get(c.setId) ?? [];
    list.push(c);
    bySet.set(c.setId, list);
  }
  console.log(`TCGdex asset recovery for ${gaps.length} cards in ${bySet.size} sets…`);
  await pool([...bySet.entries()], 4, async ([setId, list]) => {
    const samples = list.slice(0, 4);
    let pattern = null;
    const langs = ['en', 'fr', 'ja', 'de', 'es', 'it', 'pt', 'zh-tw'];
    for (const sample of samples) {
      for (const lang of langs) {
        for (const sid of setIdVariants(setId)) {
          for (const local of localIdVariants(sample.number).slice(0, 3)) {
            const url = tcgdexAsset(lang, sample.serie, sid, local, 'low');
            const result = await probe(url);
            note(sample, `tcgdex-${lang}`, url, result);
            if (result.ok) {
              pattern = { lang, sid };
              break;
            }
          }
          if (pattern) break;
        }
        if (pattern) break;
      }
      if (pattern) break;
    }
    if (!pattern) {
      console.log(`  ${setId}: no TCGdex asset`);
      return;
    }
    await pool(list, 10, async (c) => {
      if (c.image) return;
      for (const local of localIdVariants(c.number)) {
        const low = tcgdexAsset(pattern.lang, c.serie, pattern.sid, local, 'low');
        const cached = c.tried.find((t) => t.url === low);
        const result = cached ? { ok: cached.ok, status: cached.status, bytes: cached.bytes || 0, type: '' } : await probe(low);
        if (!cached) note(c, `tcgdex-${pattern.lang}`, low, result);
        if (!result.ok) continue;
        const high = tcgdexAsset(pattern.lang, c.serie, pattern.sid, local, 'high');
        const hi = await probe(high);
        note(c, `tcgdex-${pattern.lang}-high`, high, hi);
        c.resolution = 'tcgdex-asset';
        c.image = result.ok ? low : high;
        c.high = hi.ok ? high : undefined;
        c.replaces = Boolean(c.primary && c.tried.some((t) => t.url === c.primary && t.ok === false && t.status >= 400));
        c.bytes = hi.ok ? hi.bytes : result.bytes;
        return;
      }
    });
    const hit = list.filter((c) => c.resolution === 'tcgdex-asset').length;
    console.log(`  ${setId}: ${hit}/${list.length} via TCGdex ${pattern.lang}/${pattern.sid}`);
  });
}

async function loadPtSets() {
  const res = await getJson(`${PTCG}/sets?pageSize=250&select=id,name,total`);
  return res?.data ?? [];
}

function findPtSet(sets, card) {
  if (PT_ID[card.setId] && sets.some((s) => s.id === PT_ID[card.setId])) return PT_ID[card.setId];
  const guess = guessPtId(card.setId);
  const byId = sets.find((s) => s.id === guess || s.id === card.setId);
  if (byId) return byId.id;
  const n = norm(card.setName);
  const byName = sets.filter((s) => norm(s.name) === n);
  if (byName.length === 1) return byName[0].id;
  const words = card.setName.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && w !== 'pokemon');
  const loose = sets.filter((s) => words.length && words.every((w) => s.name.toLowerCase().includes(w)));
  return loose.length === 1 ? loose[0].id : null;
}

const sameName = (a, b) => {
  const strip = (s) => norm(String(s || '').replace(/^basic\s+/i, ''));
  const x = strip(a);
  const y = strip(b);
  return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x));
};

/** Match a Card Vault card to a pokemontcg.io card by name — never by number alone. */
function matchPtCard(card, ptCards, siblings) {
  const byNum = new Map(ptCards.map((c) => [numKey(c.number), c]));
  const numHit = byNum.get(numKey(card.number));
  if (numHit && sameName(numHit.name, card.name)) return numHit;

  const byName = new Map();
  for (const c of [...ptCards].sort((a, b) => numKey(a.number).localeCompare(numKey(b.number), undefined, { numeric: true }))) {
    const n = norm(c.name ?? '');
    byName.set(n, [...(byName.get(n) ?? []), c]);
  }
  let group = byName.get(norm(card.name));
  if (!group) {
    const loose = [...byName.entries()].filter(([k]) => k.startsWith(norm(card.name)) || norm(card.name).startsWith(k));
    if (loose.length === 1) group = loose[0][1];
  }
  if (!group?.length) return undefined;
  if (group.length === 1) return group[0];
  const ours = siblings
    .filter((s) => sameName(s.name, card.name))
    .sort((a, b) => numKey(a.number).localeCompare(numKey(b.number), undefined, { numeric: true }));
  const i = ours.findIndex((s) => s.cardId === card.cardId);
  return ours.length === group.length && i >= 0 ? group[i] : undefined;
}

async function recoverPtcg(cards) {
  const gaps = cards.filter((c) => c.kind === 'card' && !c.image && !c.unchecked);
  if (!gaps.length) return;
  console.log(`pokemontcg.io recovery for ${gaps.length} cards (name-verified only)…`);
  const sets = await loadPtSets();
  const bySet = new Map();
  for (const c of gaps) {
    const list = bySet.get(c.setId) ?? [];
    list.push(c);
    bySet.set(c.setId, list);
  }
  for (const [setId, list] of bySet) {
    const ptId = findPtSet(sets, list[0]);
    let ptCards = [];
    if (ptId) {
      try {
        for (let page = 1; page <= 6; page++) {
          const res = await getJson(
            `${PTCG}/cards?q=set.id:${encodeURIComponent(ptId)}&pageSize=250&page=${page}&select=number,name,images`,
          );
          const data = res?.data ?? [];
          ptCards.push(...data);
          if (!data.length || ptCards.length >= (res.totalCount ?? data.length)) break;
        }
      } catch (e) {
        console.log(`  ${setId}: pokemontcg API failed (${e.message})`);
      }
    }
    await pool(list, 8, async (c) => {
      // Fill-only: never overwrite a working image. Number-only URL guesses are forbidden —
      // Classic Collection (me55c) uses original print numbers, so raw localId matching jumbled art (#26).
      const match = matchPtCard(c, ptCards, list);
      if (!match) return;
      const candidates = [];
      if (match.images?.large) candidates.push(['pokemontcg-large', match.images.large]);
      if (match.images?.small) candidates.push(['pokemontcg-small', match.images.small]);
      let small;
      let large;
      for (const [source, url] of candidates) {
        const result = await probe(url);
        note(c, source, url, result);
        if (!result.ok) continue;
        if (url.includes('_hires') || url.includes('/large') || source === 'pokemontcg-large') large = { url, bytes: result.bytes };
        else small = { url, bytes: result.bytes };
        if (small && large) break;
      }
      const best = small ?? large;
      if (!best) return;
      c.resolution = 'pokemontcg';
      c.image = best.url;
      c.high = large && large.url !== best.url ? large.url : undefined;
      // Only replace a catalog URL that this audit already probed as a hard miss (not a blank).
      c.replaces = Boolean(c.primary && c.tried.some((t) => t.url === c.primary && t.ok === false && t.status >= 400));
      c.bytes = (large ?? small).bytes;
    });
    console.log(`  ${setId}: ${list.filter((c) => c.resolution === 'pokemontcg').length}/${list.length} via pokemontcg${ptId ? ` (${ptId})` : ' (no set match)'}`);
  }
}

async function recoverTcgplayer(cards) {
  const gaps = cards.filter((c) => !c.image && !c.unchecked);
  if (!gaps.length) return;
  console.log(`TCGplayer product photos for ${gaps.length} still-missing cards…`);
  await pool(gaps, 4, async (c) => {
    let ids = c.tcgplayerId ? [c.tcgplayerId] : [];
    if (c.kind === 'card') {
      try {
        const full = await getJson(`${TCGDEX}/cards/${encodeURIComponent(c.cardId)}`);
        if (full) {
          c.variants = variantLabels(full);
          c.rarity = full.rarity ?? '';
          ids = [...new Set([...ids, ...productIds(full)])];
        }
      } catch (e) {
        c.variants = c.variants ?? [`(card details unavailable: ${e.message})`];
      }
    }
    for (const id of ids) {
      const url = `https://tcgplayer-cdn.tcgplayer.com/product/${id}_200w.jpg`;
      const result = await probe(url);
      note(c, 'tcgplayer', url, result);
      if (!result.ok) continue;
      const big = `https://tcgplayer-cdn.tcgplayer.com/product/${id}_in_1000x1000.jpg`;
      const hi = await probe(big);
      note(c, 'tcgplayer-large', big, hi);
      c.resolution = 'tcgplayer';
      c.image = url;
      c.high = hi.ok ? big : undefined;
      c.replaces = Boolean(c.primary && c.tried.some((t) => t.url === c.primary && t.ok === false && t.status >= 400));
      c.bytes = result.bytes;
      return;
    }
  });
}

function safeFile(id) {
  return `${id.replace(/[^a-zA-Z0-9._-]+/g, '_')}.webp`;
}

function ff(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => {
      err += d.toString();
    });
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.slice(-500)))));
  });
}

async function drawCard({ file, setName, number, name, rarity }) {
  const dir = mkdtempSync(join(tmpdir(), 'cvart-'));
  const write = (n, text) => writeFileSync(join(dir, n), text.replace(/\s+/g, ' ').trim());
  write('set.txt', (setName || 'Pokemon').slice(0, 42));
  write('num.txt', number ? `#${number}` : ' ');
  write('name.txt', (name || 'Card').slice(0, 34));
  write('rarity.txt', (rarity || ' ').slice(0, 28));
  const text = (fileName, size, color, x, y, font) =>
    `drawtext=fontfile=${font}:textfile=${join(dir, fileName)}:fontsize=${size}:fontcolor=${color}:x=${x}:y=${y}`;
  // No grey "art pending" slab — name and number on the card frame until a real scan exists.
  const vf = [
    `drawbox=x=16:y=16:w=${CARD_W - 32}:h=${CARD_H - 32}:color=0x1B2433:t=14`,
    `drawbox=x=34:y=34:w=${CARD_W - 68}:h=${CARD_H - 68}:color=0xC4A46A:t=3`,
    `drawbox=x=70:y=150:w=${CARD_W - 140}:h=2:color=0xC4A46A:t=fill`,
    `drawbox=x=70:y=560:w=${CARD_W - 140}:h=2:color=0xC4A46A:t=fill`,
    text('set.txt', 22, '0x5C6B82', '(w-text_w)/2', '78', FONT),
    text('name.txt', 36, '0x1B2433', '(w-text_w)/2', '(h-text_h)/2', FONT_BOLD),
    text('num.txt', 26, '0x243044', '(w-text_w)/2', '620', FONT_BOLD),
    text('rarity.txt', 20, '0x5C6B82', '(w-text_w)/2', '680', FONT),
  ].join(',');
  try {
    await ff([
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=0xF4F0E6:s=${CARD_W}x${CARD_H},format=rgb24`,
      '-vf',
      vf,
      '-frames:v',
      '1',
      '-c:v',
      'libwebp',
      '-quality',
      '68',
      '-pix_fmt',
      'rgb24',
      file,
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function generatePlaceholders(cards) {
  const gaps = cards.filter((c) => !c.image && !c.unchecked);
  if (!gaps.length) return;
  const dir = join(ROOT, 'public/art-pending');
  await mkdir(dir, { recursive: true });
  console.log(`Generating ${gaps.length} placeholder cards…`);
  await pool(gaps, 4, async (c) => {
    const name = safeFile(c.cardId);
    const file = join(dir, name);
    await drawCard({
      file,
      setName: c.setName,
      number: c.number,
      name: c.name,
      rarity: c.variantLabel || c.rarity || '',
    });
    c.resolution = 'generated';
    c.image = `art-pending/${name}`;
    c.replaces = Boolean(c.primary);
    c.local = true;
  });
  if (!existsSync(join(dir, 'pending.webp'))) {
    await drawCard({ file: join(dir, 'pending.webp'), setName: 'Pokemon', number: '', name: 'Card', rarity: '' });
  }
  if (!existsSync(join(dir, 'sealed-pending.webp'))) {
    await drawCard({
      file: join(dir, 'sealed-pending.webp'),
      setName: 'Sealed product',
      number: '',
      name: 'Product photo pending',
      rarity: '',
    });
  }
}

async function auditSealed() {
  if (ONLY_SET) return [];
  let index;
  try {
    index = await getJson(`${LIVE}data/sealed/index.json`);
  } catch (e) {
    console.log(`Sealed index unreachable: ${e.message}`);
    return [];
  }
  if (!index?.sets) {
    console.log('No published sealed index.');
    return [];
  }
  const ids = Object.keys(index.sets);
  console.log(`Checking sealed products for ${ids.length} sets…`);
  const files = await pool(ids, 6, async (id) => {
    try {
      return await getJson(`${LIVE}data/sealed/${encodeURIComponent(id)}.json`);
    } catch {
      return null;
    }
  });
  const products = [];
  for (const file of files) {
    if (!file?.products) continue;
    for (const p of file.products) {
      products.push({
        kind: 'sealed',
        setId: file.setId,
        setName: p.group || file.setId,
        cardId: `sealed-${p.id}`,
        productId: p.id,
        number: String(p.id),
        name: p.name,
        primary: p.image || null,
        tried: [],
        resolution: null,
        image: null,
        replaces: false,
      });
    }
  }
  await pool(products, 10, async (p) => {
    if (!p.primary) return;
    const result = await probe(p.primary);
    note(p, 'sealed-listed', p.primary, result);
    if (result.ok) {
      p.resolution = 'primary';
      p.image = p.primary;
      return;
    }
    if (result.status === 0) {
      p.unchecked = true;
      return;
    }
    const alt = p.primary.includes('_200w.')
      ? p.primary.replace('_200w.jpg', '_in_1000x1000.jpg')
      : p.primary.replace(/(\.\w+)(\?.*)?$/, '_200w.jpg');
    if (alt !== p.primary) {
      const hi = await probe(alt);
      note(p, 'sealed-alt', alt, hi);
      if (hi.ok) {
        p.resolution = 'tcgplayer';
        p.image = alt;
        p.replaces = true;
      }
    }
  });
  const missing = products.filter((p) => !p.image && !p.unchecked);
  if (missing.length) {
    const dir = join(ROOT, 'public/art-pending');
    await mkdir(dir, { recursive: true });
    await pool(missing, 4, async (p) => {
      const name = safeFile(p.cardId);
      await drawCard({ file: join(dir, name), setName: p.setName, number: '', name: p.name.slice(0, 34), rarity: 'Sealed' });
      p.resolution = 'generated';
      p.image = `art-pending/${name}`;
      p.replaces = Boolean(p.primary);
      p.local = true;
    });
  }
  console.log(
    `Sealed: ${products.length} products, primary ok ${products.filter((p) => p.resolution === 'primary').length}, recovered ${products.filter((p) => p.resolution === 'tcgplayer').length}, generated ${missing.length}`,
  );
  return products;
}

function triedText(card) {
  const parts = [];
  for (const t of card.tried) {
    const host = t.url.replace(/^https?:\/\//, '').split('/').slice(0, 2).join('/');
    parts.push(`${t.source} ${t.ok ? 'ok' : t.status || 'fail'} (${host})`);
  }
  return parts.join('; ') || '(no image field on the card)';
}

function mdCell(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

async function folderSize(dir) {
  if (!existsSync(dir)) return { files: 0, bytes: 0 };
  const names = await readdir(dir);
  let bytes = 0;
  for (const n of names) bytes += (await stat(join(dir, n))).size;
  return { files: names.length, bytes };
}

function countBy(cards, key) {
  const map = new Map();
  for (const c of cards) {
    const id = c.setId;
    const row = map.get(id) ?? { setId: id, setName: c.setName, missing: 0, recovered: 0, generated: 0, unchecked: 0 };
    row.missing++;
    if (c.unchecked && !c.image) row.unchecked++;
    else if (c.resolution === 'generated') row.generated++;
    else if (c.image && c.resolution !== 'primary') row.recovered++;
    map.set(id, row);
  }
  return [...map.values()].sort((a, b) => b.missing - a.missing || a.setId.localeCompare(b.setId));
}

async function writeOutputs(cards, sealed) {
  const gaps = cards.filter((c) => c.resolution !== 'primary');
  const byResolution = (list, key) => list.filter((c) => c.resolution === key).length;
  const artDir = join(ROOT, 'public/art-pending');
  const size = await folderSize(artDir);
  const summary = {
    generatedAt: new Date().toISOString(),
    cardsChecked: cards.filter((c) => c.kind === 'card').length,
    guideImagesChecked: cards.filter((c) => c.kind === 'guide').length,
    primaryOk: cards.filter((c) => c.resolution === 'primary').length,
    missingOrBroken: gaps.length,
    recoveredTcgdex: byResolution(gaps, 'tcgdex-asset'),
    recoveredPokemontcg: byResolution(gaps, 'pokemontcg'),
    recoveredTcgplayer: byResolution(gaps, 'tcgplayer'),
    generated: byResolution(gaps, 'generated'),
    unchecked: cards.filter((c) => c.unchecked && !c.image).length,
    sealedChecked: sealed.length,
    sealedPrimaryOk: sealed.filter((s) => s.resolution === 'primary').length,
    sealedRecovered: sealed.filter((s) => s.resolution && s.resolution !== 'primary' && s.resolution !== 'generated').length,
    sealedGenerated: sealed.filter((s) => s.resolution === 'generated').length,
    sealedUnchecked: sealed.filter((s) => s.unchecked && !s.image).length,
    placeholderFiles: size.files,
    placeholderBytes: size.bytes,
    dimensions: { width: CARD_W, height: CARD_H, note: 'Matches TCGdex high.webp and pokemontcg.io hires (600×825). Binder pockets use aspect-ratio 63/88 with object-fit: cover.' },
  };
  const bySet = countBy(gaps, 'set');
  const cardRows = gaps.map((c) => ({
    setId: c.setId,
    setName: c.setName,
    number: c.number,
    name: c.name,
    cardId: c.cardId,
    kind: c.kind,
    variants: c.variants ?? (c.variantLabel ? [c.variantLabel] : ['all printings share this image']),
    sourcesTried: c.tried.map(({ source, url, status, ok }) => ({ source, url, status, ok })),
    resolution: c.unchecked && !c.image ? 'unchecked' : c.resolution,
    image: c.image,
    high: c.high ?? null,
  }));
  const sealedGaps = sealed.filter((s) => s.resolution !== 'primary');
  const fallbackCards = {};
  for (const c of gaps) {
    if (!c.image) continue;
    fallbackCards[c.cardId] = {
      image: c.image,
      ...(c.high ? { high: c.high } : {}),
      source: c.resolution,
      replaces: Boolean(c.replaces),
    };
  }
  const fallbackSealed = {};
  for (const s of sealedGaps) {
    if (!s.image) continue;
    fallbackSealed[String(s.productId)] = {
      image: s.image,
      source: s.resolution,
      replaces: Boolean(s.replaces),
    };
  }
  const fallbackDoc = {
    version: 1,
    generatedAt: summary.generatedAt,
    dimensions: summary.dimensions,
    cards: fallbackCards,
    sealed: fallbackSealed,
  };
  const auditDoc = { summary, bySet, cards: cardRows, sealed: sealedGaps.map((s) => ({
    setId: s.setId,
    productId: s.productId,
    name: s.name,
    sourcesTried: s.tried.map(({ source, url, status, ok }) => ({ source, url, status, ok })),
    resolution: s.unchecked && !s.image ? 'unchecked' : s.resolution,
    image: s.image,
  })) };

  if (NO_WRITE) {
    console.log(JSON.stringify(summary, null, 2));
    return summary;
  }

  await mkdir(join(ROOT, 'src/data'), { recursive: true });
  await writeFile(join(ROOT, 'src/data/image-fallbacks.json'), JSON.stringify(fallbackDoc));
  await writeFile(join(ROOT, 'src/data/missing-art.json'), JSON.stringify(auditDoc));
  await mkdir(dirname(REPORT), { recursive: true });
  await writeFile(REPORT, renderReport(summary, bySet, cardRows, auditDoc.sealed));
  saveCache();
  console.log(`Wrote ${REPORT}`);
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

function renderReport(summary, bySet, cards, sealed) {
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  const when = new Date(summary.generatedAt).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' });
  const lines = [];
  lines.push('# Missing card art');
  lines.push('');
  lines.push(`Audit ran ${when} (America/Chicago). Every English set Card Vault loads from TCGdex was checked (digital-only Pokémon TCG Pocket is excluded, same as the app). Each card image the binder actually requests (\`/low.webp\`, or the guide image for 30th Celebration fixed printings) was probed with HEAD, with retries. Variants of one card share that picture in this app, so one check covers every printing; the variant column lists the printings when the card details were loaded.`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push(`- **${summary.cardsChecked.toLocaleString()}** catalog cards checked, plus **${summary.guideImagesChecked}** fixed guide images.`);
  lines.push(`- **${summary.primaryOk.toLocaleString()}** already resolve from the URL the app was using.`);
  lines.push(`- **${summary.missingOrBroken.toLocaleString()}** were missing or broken.`);
  lines.push(`- **${summary.recoveredTcgdex.toLocaleString()}** recovered from another TCGdex asset path or language (same CDN the app already uses).`);
  lines.push(`- **${summary.recoveredPokemontcg.toLocaleString()}** recovered from pokemontcg.io scans.`);
  lines.push(`- **${summary.recoveredTcgplayer.toLocaleString()}** fall back to a TCGplayer product photo the price data already points at.`);
  lines.push(`- **${summary.generated.toLocaleString()}** use a generated placeholder (no allowed photo could be reached).`);
  lines.push(`- **${summary.unchecked}** could not be checked (network error after retries) and were left unchanged.`);
  lines.push(`- Sealed products: **${summary.sealedChecked.toLocaleString()}** checked, **${summary.sealedPrimaryOk.toLocaleString()}** ok, **${summary.sealedRecovered}** alternate URL, **${summary.sealedGenerated}** placeholder, **${summary.sealedUnchecked}** unchecked.`);
  lines.push(`- Local stand-in art: **${summary.placeholderFiles}** files, **${kb(summary.placeholderBytes)}** under \`public/art-pending/\`. Each card is ${summary.dimensions.width}×${summary.dimensions.height} WebP. ${summary.dimensions.note}`);
  lines.push('');
  lines.push('Recovered remote images are hotlinked, not copied into the repo. Generated frames are original drawings (set name, card number, card name, and a small “art pending” line on a neutral card frame). They are the last step in the image chain, after TCGdex, pokemontcg.io, and the existing TCGplayer product photo.');
  lines.push('');
  lines.push('## Counts by set');
  lines.push('');
  lines.push('| Set | Name | Missing or broken | Recovered | Generated | Unchecked |');
  lines.push('| --- | --- | ---: | ---: | ---: | ---: |');
  for (const row of bySet) {
    lines.push(`| ${mdCell(row.setId)} | ${mdCell(row.setName)} | ${row.missing} | ${row.recovered} | ${row.generated} | ${row.unchecked} |`);
  }
  lines.push('');
  lines.push('## Cards');
  lines.push('');
  lines.push('| Set | Number | Name | Variants | Sources tried | Resolution |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const c of cards) {
    const variants = (c.variants ?? []).join(', ');
    const tried = c.sourcesTried.map((t) => `${t.source} ${t.ok ? 'ok' : t.status || 'fail'}`).join('; ');
    lines.push(`| ${mdCell(c.setId)} | ${mdCell(c.number)} | ${mdCell(c.name)} | ${mdCell(variants)} | ${mdCell(tried)} | ${mdCell(c.resolution)} |`);
  }
  lines.push('');
  lines.push('## Sealed products that were not already ok');
  lines.push('');
  if (!sealed.length) lines.push('None. Every published sealed-product image resolved, or no sealed catalog was published.');
  else {
    lines.push('| Set | Product | Name | Sources tried | Resolution |');
    lines.push('| --- | ---: | --- | --- | --- |');
    for (const s of sealed) {
      const tried = s.sourcesTried.map((t) => `${t.source} ${t.ok ? 'ok' : t.status || 'fail'}`).join('; ');
      lines.push(`| ${mdCell(s.setId)} | ${s.productId} | ${mdCell(s.name)} | ${mdCell(tried)} | ${mdCell(s.resolution)} |`);
    }
  }
  lines.push('');
  lines.push('## Rights');
  lines.push('');
  lines.push('Card artwork and photographs are owned by The Pokémon Company and the publishers of each scan. This app does not claim copyright in those pictures.');
  lines.push('');
  lines.push('- **TCGdex** (`api.tcgdex.net`, `assets.tcgdex.net`) is the source the app already credits in the footer. Extra language folders and set-id spellings on that same asset host are the same collection, not a new scrape. Their API is offered for this kind of use; the pictures themselves stay the rights-holders’.');
  lines.push('- **pokemontcg.io** (`images.pokemontcg.io`) publishes an API for applications and asks for attribution. The footer already credits it. Scans are hotlinked at the URL the API returns. They were not copied into this repository.');
  lines.push('- **TCGplayer CDN** product photos are already the app’s last resort when a product id is known from price data (`tcgplayer-cdn.tcgplayer.com/product/…`). They are hotlinked, not rehosted. TCGplayer’s site terms are stricter about copying site content than the two card APIs, so these URLs are only used when TCGdex and pokemontcg.io have no picture, and the licensing position is weaker. None of those files were saved into the repo.');
  lines.push('- **PokéCottage** URLs already committed for 30th Celebration guide slots were only checked, not scraped from new pages. A guide image that 404s is replaced with a generated frame.');
  lines.push('- Sites that do not grant this use were not scraped: Bulbapedia, PokéBeach, Limitless TCG, eBay, the TCGplayer website, and the official Pokémon card site.');
  lines.push('- **Generated frames** in `public/art-pending/` are original. They are visually a blank card (paper, border, set name, number, name) with a small “art pending” mark so they are not mistaken for official art.');
  lines.push('');
  lines.push('## What is still not a real scan');
  lines.push('');
  const generated = cards.filter((c) => c.resolution === 'generated');
  if (!generated.length) lines.push('Every missing catalog image was recovered from TCGdex, pokemontcg.io, or an existing TCGplayer product photo.');
  else {
    lines.push(`${generated.length} cards have no picture on the sources above. They show the generated frame until a scan exists. Re-run \`node scripts/audit-missing-art.mjs\` to pick up new CDN art.`);
    lines.push('');
    for (const c of generated) lines.push(`- ${c.setName} (${c.setId}) #${c.number} ${c.name}`);
  }
  lines.push('');
  return lines.join('\n');
}

async function verifyExisting() {
  const fallbackPath = join(ROOT, 'src/data/image-fallbacks.json');
  const auditPath = join(ROOT, 'src/data/missing-art.json');
  const fallbacks = JSON.parse(await readFile(fallbackPath, 'utf8'));
  const audit = JSON.parse(await readFile(auditPath, 'utf8'));
  const missing = [];
  for (const card of audit.cards) {
    const fb = fallbacks.cards[card.cardId];
    if (!fb?.image) {
      missing.push(`${card.cardId} has no fallback`);
      continue;
    }
    if (fb.image.startsWith('art-pending/')) {
      if (!existsSync(join(ROOT, 'public', fb.image))) missing.push(`${card.cardId} missing file ${fb.image}`);
    } else if (!/^https:\/\//.test(fb.image)) missing.push(`${card.cardId} bad url`);
  }
  for (const name of ['pending.webp', 'sealed-pending.webp']) {
    if (!existsSync(join(ROOT, 'public/art-pending', name))) missing.push(`missing ${name}`);
  }
  if (audit.summary.unchecked > 0) missing.push(`${audit.summary.unchecked} cards were unchecked`);
  if (missing.length) {
    console.error(missing.slice(0, 30).join('\n'));
    console.error(`${missing.length} problems`);
    process.exit(1);
  }
  console.log(`Verified ${audit.cards.length} gap records and local stand-in files.`);
}

async function main() {
  if (VERIFY) {
    await verifyExisting();
    return;
  }
  const cards = await loadCatalog();
  if (!ONLY_SET) cards.push(...loadGuideImages());
  await checkPrimaries(cards);
  await recoverTcgdex(cards);
  await recoverPtcg(cards);
  await recoverTcgplayer(cards);
  // Variant names for gaps that were not fetched during the TCGplayer pass.
  const unlabeled = cards.filter((c) => c.kind === 'card' && c.resolution !== 'primary' && !c.variants);
  if (unlabeled.length) {
    console.log(`Loading variant names for ${unlabeled.length} cards…`);
    await pool(unlabeled, 4, async (c) => {
      try {
        const full = await getJson(`${TCGDEX}/cards/${encodeURIComponent(c.cardId)}`);
        c.variants = variantLabels(full);
        c.rarity = c.rarity || full?.rarity || '';
      } catch {
        c.variants = ['all printings share this image'];
      }
    });
  }
  let sealed = [];
  if (!NO_WRITE) {
    await generatePlaceholders(cards);
    sealed = await auditSealed();
  }
  const summary = await writeOutputs(cards, sealed);
  const unresolved = (summary?.unchecked ?? 0) + cards.filter((c) => !c.image && !c.unchecked && c.resolution !== 'primary').length;
  if (!NO_WRITE && unresolved > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
