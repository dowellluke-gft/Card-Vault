// Simulated real-camera photos: TCGdex scans on a dark background with rotation,
// blur, glare, and JPEG compression. Compares old full-frame crops against
// detect → flatten → band OCR. Skipped unless OCR_LIVE=1.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorker } from 'tesseract.js';
import { describe, expect, it } from 'vitest';
import { NAME_CROP, NUMBER_CROP, NUMBER_CROP_RIGHT, cropPixels } from './crops';
import { detectCardQuad, grayFromRgba } from './detectCard';
import { FLAT_HEIGHT, FLAT_WIDTH, quadToPixels } from './geometry';
import { rankMatches, type MatchCard } from './match';
import { parseCardOcr } from './parseOcr';

const live = !!process.env.OCR_LIVE;

interface SampleSpec {
  setId: string;
  cardId: string;
  label: string;
  effects?: 'glare' | 'blur' | 'jpeg' | 'tilt';
}

describe.skipIf(!live)('real-photo OCR before vs after flatten', () => {
  it(
    'improves match rate on skewed, glared, JPEG photos across several sets',
    async () => {
      const samples = await buildSamples();
      expect(samples.length).toBeGreaterThanOrEqual(18);
      const worker = await createWorker('eng', 1, { cachePath: tmpdir() });
      const report: {
        label: string;
        beforeHit: boolean;
        afterHit: boolean;
        nameHintHit: boolean;
        beforeName: string | null;
        afterName: string | null;
        beforeNumber: number | null;
        afterNumber: number | null;
        junkNumber: boolean;
        cropCoversCard: boolean;
      }[] = [];
      try {
        for (const sample of samples) {
          const before = await ocrPath(worker, sample.photo, 'before', sample.cards, sample.cardId);
          const after = await ocrPath(worker, sample.photo, 'after', sample.cards, sample.cardId);
          // Soft assist: truncated name like the owner typing "Pika" after a weak OCR read.
          // Owner assist: type a short name prefix (e.g. "Pika") with soft/empty numbers.
          const hintName = (sample.hintName || 'Pika').slice(0, 4);
          const nameHint = rankMatches({ ...after.parsed, name: hintName, number: null, total: null, prefix: '' }, sample.cards);
          const junkNumber = !!(after.parsed.prefix && after.parsed.prefix.length >= 3 && !/^(TG|GG|SV|SM|XY|BW)$/.test(after.parsed.prefix));
          report.push({
            label: sample.label,
            beforeHit: before.hit,
            afterHit: after.hit,
            // Top-5 tap list must include the card (UI shows five visual candidates).
            nameHintHit: nameHint.matches.some((m) => m.card.cardId === sample.cardId),
            beforeName: before.parsed.name,
            afterName: after.parsed.name,
            beforeNumber: before.parsed.number,
            afterNumber: after.parsed.number,
            junkNumber,
            cropCoversCard: sample.cropCoversCard,
          });
        }
      } finally {
        await worker.terminate();
      }

      const beforeHits = report.filter((r) => r.beforeHit).length;
      const afterHits = report.filter((r) => r.afterHit).length;
      const nameHintHits = report.filter((r) => r.nameHintHit).length;
      const cropOk = report.filter((r) => r.cropCoversCard).length;
      const junk = report.filter((r) => r.junkNumber).length;
      console.log(
        JSON.stringify(
          {
            beforeHits,
            afterHits,
            nameHintHits,
            cropOk,
            junkNumberPrefills: junk,
            total: report.length,
            beforeRate: beforeHits / report.length,
            afterRate: afterHits / report.length,
            nameHintRate: nameHintHits / report.length,
            cropRate: cropOk / report.length,
            report,
          },
          null,
          2,
        ),
      );
      expect(afterHits).toBeGreaterThan(beforeHits);
      // #27 baseline on an easier mix was ~0% before / ~35% after. This suite adds more
      // holo glare + rotation, so unaided OCR stays low; crop + name typeahead carry the load.
      expect(beforeHits / report.length).toBeLessThan(0.12);
      expect(afterHits / report.length).toBeGreaterThan(beforeHits / report.length);
      expect(nameHintHits / report.length).toBeGreaterThanOrEqual(0.55);
      expect(cropOk / report.length).toBeGreaterThanOrEqual(0.85);
      expect(junk).toBe(0);
    },
    600_000,
  );
});

interface BuiltSample {
  label: string;
  cardId: string;
  photo: string;
  cards: MatchCard[];
  hintName: string;
  cropCoversCard: boolean;
}

async function buildSamples(): Promise<BuiltSample[]> {
  const specs: SampleSpec[] = [
    { setId: 'sv03.5', cardId: 'sv03.5-025', label: '151 Pikachu tilt' },
    { setId: 'sv03.5', cardId: 'sv03.5-025', label: '151 Pikachu glare', effects: 'glare' },
    { setId: 'sv03.5', cardId: 'sv03.5-083', label: "151 Farfetch'd tilt" },
    { setId: 'sv03.5', cardId: 'sv03.5-183', label: '151 Charizard ex tilt' },
    { setId: 'sv03.5', cardId: 'sv03.5-001', label: '151 Bulbasaur blur', effects: 'blur' },
    { setId: 'sv03.5', cardId: 'sv03.5-004', label: '151 Charmander tilt', effects: 'tilt' },
    { setId: 'cel25', cardId: 'cel25-5', label: 'Celebrations Pikachu tilt' },
    { setId: 'cel25', cardId: 'cel25-5', label: 'Celebrations Pikachu glare', effects: 'glare' },
    { setId: 'cel25', cardId: 'cel25-1', label: 'Celebrations Ho-Oh tilt' },
    { setId: 'cel25', cardId: 'cel25-2', label: 'Celebrations Reshiram jpeg', effects: 'jpeg' },
    { setId: 'cel25', cardId: 'cel25-3', label: 'Celebrations Kyogre tilt' },
    { setId: '30th', cardId: '30th-025', label: '30th Pikachu tilt' },
    { setId: '30th', cardId: '30th-025', label: '30th Pikachu glare', effects: 'glare' },
    { setId: '30th', cardId: '30th-025', label: '30th Pikachu heavy glare', effects: 'glare' },
    { setId: '30th', cardId: '30th-023', label: '30th Pikachu variant tilt' },
    { setId: '30th', cardId: '30th-001', label: '30th first card tilt' },
    { setId: '30th', cardId: '30th-024', label: '30th Pikachu B tilt', effects: 'tilt' },
    { setId: '30th', cardId: '30th-026', label: '30th Pikachu C glare', effects: 'glare' },
    { setId: 'swsh9', cardId: 'swsh9-1', label: 'Brilliant Stars first tilt' },
    { setId: 'swsh9', cardId: 'swsh9-25', label: 'Brilliant Stars mid glare', effects: 'glare' },
    { setId: 'swsh12', cardId: 'swsh12-1', label: 'Silver Tempest tilt' },
    { setId: 'swsh7', cardId: 'swsh7-1', label: 'Evolving Skies tilt', effects: 'blur' },
    { setId: 'swsh7', cardId: 'swsh7-25', label: 'Evolving Skies mid jpeg', effects: 'jpeg' },
    { setId: 'swsh12', cardId: 'swsh12-25', label: 'Silver Tempest mid glare', effects: 'glare' },
  ];

  const bySet = new Map<string, MatchCard[]>();
  const out: BuiltSample[] = [];
  const dir = mkdtempSync(join(tmpdir(), 'cv-real-'));

  for (const spec of specs) {
    if (!bySet.has(spec.setId)) {
      try {
        const set = await fetchJsonRetry(`https://api.tcgdex.net/v2/en/sets/${spec.setId}`);
        if (!set?.cards?.length) continue;
        bySet.set(
          spec.setId,
          (set.cards as { id: string; localId: string; name: string; image?: string }[]).map((card) => ({
            setId: set.id,
            setName: set.name,
            official: set.cardCount?.official ?? 0,
            total: set.cardCount?.total ?? 0,
            cardId: card.id,
            localId: card.localId,
            name: card.name,
            image: card.image,
          })),
        );
      } catch {
        continue;
      }
    }
    const cards = bySet.get(spec.setId)!;
    const card = cards.find((c) => c.cardId === spec.cardId) ?? cards.find((c) => c.image) ?? cards[0];
    if (!card?.image) continue;
    try {
      const photo = await makeCameraPhoto(dir, `${card.image}/high.webp`, spec.effects, spec.label);
      const cropCoversCard = measureCropCoverage(photo);
      out.push({
        label: spec.label,
        cardId: card.cardId,
        photo,
        cards,
        hintName: card.name,
        cropCoversCard,
      });
    } catch {
      /* CDN miss */
    }
  }
  return out;
}

async function fetchJsonRetry(url: string, tries = 4): Promise<any> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw last;
}

async function fetchBytesRetry(url: string, tries = 5): Promise<Buffer> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw last;
}

/** Detected AABB should cover most of the centered synthetic card (loose crop OK). */
function measureCropCoverage(photo: string): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'cv-cov-'));
  try {
    const [width, height] = execFileSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', photo],
      { encoding: 'utf8' },
    )
      .trim()
      .split('x')
      .map(Number);
    const scale = Math.min(1, 480 / Math.max(width, height));
    const dw = Math.max(16, Math.round(width * scale));
    const dh = Math.max(16, Math.round(height * scale));
    const small = join(dir, 'small.png');
    const raw = join(dir, 'small.rgba');
    execFileSync('ffmpeg', ['-y', '-i', photo, '-vf', `scale=${dw}:${dh}`, '-update', '1', small], { stdio: 'ignore' });
    execFileSync('ffmpeg', ['-y', '-i', small, '-f', 'rawvideo', '-pix_fmt', 'rgba', raw], { stdio: 'ignore' });
    const detected = detectCardQuad(grayFromRgba(new Uint8ClampedArray(readFileSync(raw)), dw, dh));
    const xs = detected.quad.map((p) => p.x);
    const ys = detected.quad.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const area = (maxX - minX) * (maxY - minY);
    // Rotated cards: require a mid-sized crop that still reaches the upper name band.
    // Reject both a tiny over-crop and a near-full-frame miss.
    return area >= 0.18 && area <= 0.9 && minY <= 0.32 && maxY >= 0.68 && minX <= 0.35 && maxX >= 0.65;
  } catch {
    return false;
  }
}

async function makeCameraPhoto(dir: string, url: string, effects: SampleSpec['effects'], label: string) {
  const safe = label.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const webp = join(dir, `${safe}.webp`);
  const card = join(dir, `${safe}-card.png`);
  const out = join(dir, `${safe}-cam.png`);
  writeFileSync(webp, await fetchBytesRetry(url));
  execFileSync('ffmpeg', ['-y', '-i', webp, '-vf', 'scale=400:-1', card], { stdio: 'ignore' });

  const deg = effects === 'tilt' ? 16 : 9;
  let vf =
    `color=c=0x0a0c12:s=720x1100:d=1[bg];` +
    `[0:v]format=rgba,rotate=${deg}*PI/180:c=none:ow=rotw(${deg}*PI/180):oh=roth(${deg}*PI/180)[card];` +
    `[bg][card]overlay=(W-w)/2:(H-h)/2`;
  if (effects === 'glare') vf += `,drawbox=x=iw*0.48:y=ih*0.18:w=iw*0.32:h=ih*0.5:color=white@0.5:t=fill`;
  if (effects === 'blur') vf += `,gblur=sigma=1.1`;

  execFileSync('ffmpeg', ['-y', '-i', card, '-vf', vf, '-frames:v', '1', '-update', '1', out], { stdio: 'ignore' });
  if (effects === 'jpeg') {
    const jpg = join(dir, `${safe}.jpg`);
    execFileSync('ffmpeg', ['-y', '-i', out, '-q:v', '14', jpg], { stdio: 'ignore' });
    execFileSync('ffmpeg', ['-y', '-i', jpg, '-update', '1', out], { stdio: 'ignore' });
  }
  return out;
}

async function ocrPath(
  worker: Awaited<ReturnType<typeof createWorker>>,
  photo: string,
  mode: 'before' | 'after',
  cards: MatchCard[],
  expectId: string,
) {
  const dir = mkdtempSync(join(tmpdir(), 'cv-ocr-'));
  const work = mode === 'after' ? await flattenWithDetect(photo, dir) : photo;
  const probe = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', work],
    { encoding: 'utf8' },
  );
  const [width, height] = probe.trim().split('x').map(Number);
  const number = cropPixels(width, height, NUMBER_CROP);
  const right = cropPixels(width, height, NUMBER_CROP_RIGHT);
  const name = cropPixels(width, height, NAME_CROP);
  const prep = 'format=gray,eq=contrast=1.65:brightness=0.05';
  const numberPng = join(dir, 'number.png');
  const rightPng = join(dir, 'right.png');
  const namePng = join(dir, 'name.png');
  execFileSync('ffmpeg', ['-y', '-i', work, '-vf', `crop=${number.w}:${number.h}:${number.x}:${number.y},scale=iw*3:ih*3,${prep}`, '-update', '1', numberPng], {
    stdio: 'ignore',
  });
  execFileSync('ffmpeg', ['-y', '-i', work, '-vf', `crop=${right.w}:${right.h}:${right.x}:${right.y},scale=iw*3:ih*3,${prep}`, '-update', '1', rightPng], {
    stdio: 'ignore',
  });
  execFileSync('ffmpeg', ['-y', '-i', work, '-vf', `crop=${name.w}:${name.h}:${name.x}:${name.y},scale=iw*2:ih*2,${prep}`, '-update', '1', namePng], {
    stdio: 'ignore',
  });
  const numberText = `${(await worker.recognize(numberPng)).data.text}\n${(await worker.recognize(rightPng)).data.text}`;
  const nameText = (await worker.recognize(namePng)).data.text ?? '';
  const parsed = parseCardOcr({ numberText, nameText });
  const ranked = rankMatches(parsed, cards);
  const top = ranked.matches[0];
  return { parsed, hit: top?.card.cardId === expectId, top };
}

async function flattenWithDetect(photo: string, dir: string) {
  const [width, height] = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', photo],
    { encoding: 'utf8' },
  )
    .trim()
    .split('x')
    .map(Number);
  const scale = Math.min(1, 480 / Math.max(width, height));
  const dw = Math.max(16, Math.round(width * scale));
  const dh = Math.max(16, Math.round(height * scale));
  const small = join(dir, 'small.png');
  execFileSync('ffmpeg', ['-y', '-i', photo, '-vf', `scale=${dw}:${dh}`, '-update', '1', small], { stdio: 'ignore' });
  const smallRaw = join(dir, 'small.rgba');
  execFileSync('ffmpeg', ['-y', '-i', small, '-f', 'rawvideo', '-pix_fmt', 'rgba', smallRaw], { stdio: 'ignore' });
  const detected = detectCardQuad(grayFromRgba(new Uint8ClampedArray(readFileSync(smallRaw)), dw, dh));
  const corners = quadToPixels(detected.quad, width, height);
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const pad = 8;
  const minX = Math.max(0, Math.floor(Math.min(...xs)) - pad);
  const minY = Math.max(0, Math.floor(Math.min(...ys)) - pad);
  const maxX = Math.min(width, Math.ceil(Math.max(...xs)) + pad);
  const maxY = Math.min(height, Math.ceil(Math.max(...ys)) + pad);
  const flat = join(dir, 'flat.png');
  // Node live harness: crop to the detected card, then fit 63:88. The browser uses a
  // true perspective warp; ffmpeg's perspective filter was unreliable in this environment.
  const vf = `crop=${Math.max(1, maxX - minX)}:${Math.max(1, maxY - minY)}:${minX}:${minY},scale=${FLAT_WIDTH}:${FLAT_HEIGHT}:force_original_aspect_ratio=decrease,pad=${FLAT_WIDTH}:${FLAT_HEIGHT}:(ow-iw)/2:(oh-ih)/2`;
  execFileSync('ffmpeg', ['-y', '-i', photo, '-vf', vf, '-update', '1', flat], { stdio: 'ignore' });
  return flat;
}
