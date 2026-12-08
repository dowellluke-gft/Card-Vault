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
      expect(samples.length).toBeGreaterThanOrEqual(20);
      const worker = await createWorker('eng', 1, { cachePath: tmpdir() });
      const report: {
        label: string;
        beforeHit: boolean;
        afterHit: boolean;
        beforeName: string | null;
        afterName: string | null;
        beforeNumber: number | null;
        afterNumber: number | null;
      }[] = [];
      try {
        for (const sample of samples) {
          const before = await ocrPath(worker, sample.photo, 'before', sample.cards, sample.cardId);
          const after = await ocrPath(worker, sample.photo, 'after', sample.cards, sample.cardId);
          report.push({
            label: sample.label,
            beforeHit: before.hit,
            afterHit: after.hit,
            beforeName: before.parsed.name,
            afterName: after.parsed.name,
            beforeNumber: before.parsed.number,
            afterNumber: after.parsed.number,
          });
        }
      } finally {
        await worker.terminate();
      }

      const beforeHits = report.filter((r) => r.beforeHit).length;
      const afterHits = report.filter((r) => r.afterHit).length;
      console.log(JSON.stringify({ beforeHits, afterHits, total: report.length, report }, null, 2));
      expect(afterHits).toBeGreaterThan(beforeHits);
      // Synthetic rotated cards still stress English OCR; the confirm UI's name search
      // covers the rest. Require a clear lift over the old full-frame crop path.
      expect(afterHits / report.length).toBeGreaterThanOrEqual(0.25);
      expect(beforeHits / report.length).toBeLessThan(0.15);
    },
    600_000,
  );
});

interface BuiltSample {
  label: string;
  cardId: string;
  photo: string;
  cards: MatchCard[];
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
    { setId: '30th', cardId: '30th-023', label: '30th Pikachu variant tilt' },
    { setId: '30th', cardId: '30th-001', label: '30th first card tilt' },
    { setId: '30th', cardId: '30th-024', label: '30th Pikachu B tilt', effects: 'tilt' },
    { setId: 'swsh9', cardId: 'swsh9-1', label: 'Brilliant Stars first tilt' },
    { setId: 'swsh9', cardId: 'swsh9-25', label: 'Brilliant Stars mid glare', effects: 'glare' },
    { setId: 'sv1', cardId: 'sv1-1', label: 'SV Base Sprigatito tilt' },
    { setId: 'sv1', cardId: 'sv1-4', label: 'SV Base Fuecoco jpeg', effects: 'jpeg' },
    { setId: 'sv2', cardId: 'sv2-1', label: 'Paldea Evolved tilt' },
    { setId: 'sv3', cardId: 'sv3-1', label: 'Obsidian Flames tilt' },
    { setId: 'swsh12', cardId: 'swsh12-1', label: 'Silver Tempest tilt' },
    { setId: 'swsh7', cardId: 'swsh7-1', label: 'Evolving Skies tilt', effects: 'blur' },
  ];

  const bySet = new Map<string, MatchCard[]>();
  const out: BuiltSample[] = [];
  const dir = mkdtempSync(join(tmpdir(), 'cv-real-'));

  for (const spec of specs) {
    if (!bySet.has(spec.setId)) {
      try {
        const set = await (await fetch(`https://api.tcgdex.net/v2/en/sets/${spec.setId}`)).json();
        bySet.set(
          spec.setId,
          (set.cards as { id: string; localId: string; name: string; image?: string }[]).map((card) => ({
            setId: set.id,
            setName: set.name,
            official: set.cardCount.official,
            total: set.cardCount.total,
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
      out.push({ label: spec.label, cardId: card.cardId, photo, cards });
    } catch {
      /* CDN miss */
    }
  }
  return out;
}

async function makeCameraPhoto(dir: string, url: string, effects: SampleSpec['effects'], label: string) {
  const safe = label.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const webp = join(dir, `${safe}.webp`);
  const card = join(dir, `${safe}-card.png`);
  const out = join(dir, `${safe}-cam.png`);
  writeFileSync(webp, Buffer.from(await (await fetch(url)).arrayBuffer()));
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
