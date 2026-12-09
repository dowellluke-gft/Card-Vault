// Visual + geometry regression using TCGdex assets composited onto phone frames.
// Writes source/processed JPEGs under the Project media folder for PR review.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectCardQuad, grayFromRgba } from './detectCard';
import { computeMarginCrop, cropContainsCardWithMargin, CROP_MARGIN } from './flatten';
import { CARD_ASPECT } from './geometry';

// Opt-in: needs ffmpeg + network (TCGdex). CI keeps this skipped; agent runs with MARGIN_CROP_VISUAL=1.
const live = !!process.env.MARGIN_CROP_VISUAL;
const OUT =
  process.env.MARGIN_CROP_OUT ||
  (live ? '/cursor/stores/bc-e7bc485b-9d15-4041-a93c-6175d4e8ddbc/media/scanner-margin-fix' : join(tmpdir(), 'cv-margin-out'));
const WORK = mkdtempSync(join(tmpdir(), 'cv-margin-'));

const SAMPLES = [
  {
    // Hand-held fill — owner Jirachi-ex style (card fills most of a tall phone frame).
    label: 'jirachi-hand-fill',
    url: 'https://assets.tcgdex.net/en/sm/sm8/42/high.webp',
    layout: 'fill' as const,
  },
  {
    label: 'jirachi-tilted',
    url: 'https://assets.tcgdex.net/en/sm/sm8/42/high.webp',
    layout: 'tilt' as const,
  },
  {
    label: 'jirachi-fingers',
    url: 'https://assets.tcgdex.net/en/sm/sm8/42/high.webp',
    layout: 'fingers' as const,
  },
  {
    label: 'pikachu-table',
    url: 'https://assets.tcgdex.net/en/swsh/swshp/SWSH020/high.webp',
    layout: 'table' as const,
  },
];

describe.skipIf(!live)('margin-safe crop visuals (TCGdex composites)', () => {
  it(
    'keeps all four card edges inside the processed crop with margin',
    async () => {
      mkdirSync(OUT, { recursive: true });
      const report: Record<string, unknown>[] = [];

      for (const sample of SAMPLES) {
        const webp = join(WORK, `${sample.label}.webp`);
        const cardPng = join(WORK, `${sample.label}-card.png`);
        const source = join(OUT, `source-${sample.label}.jpg`);
        const processed = join(OUT, `processed-${sample.label}.jpg`);

        if (!existsSync(webp)) {
          const res = await fetch(sample.url);
          expect(res.ok).toBe(true);
          writeFileSync(webp, Buffer.from(await res.arrayBuffer()));
        }
        execFileSync('ffmpeg', ['-y', '-i', webp, '-vf', 'scale=420:-1', cardPng], { stdio: 'ignore' });

        const geometry = composeScene(cardPng, source, sample.layout);
        const cropInfo = runDetectAndCrop(source, geometry, processed);
        const check = cropContainsCardWithMargin(
          cropInfo,
          geometry.card,
          { width: geometry.W, height: geometry.H },
          sample.layout === 'fill' ? 0 : 0.04,
        );

        // No black letterbox: processed dimensions match the crop aspect (not forced 63:88 pad).
        const probe = execFileSync(
          'ffprobe',
          ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', processed],
          { encoding: 'utf8' },
        )
          .trim()
          .split('x')
          .map(Number);
        const [pw, ph] = probe;
        // ffmpeg crop can round by ±1 vs our integer box.
        expect(Math.abs(pw - cropInfo.sw)).toBeLessThanOrEqual(1);
        expect(Math.abs(ph - cropInfo.sh)).toBeLessThanOrEqual(1);
        // Must not be a black-padded 504×704 letterbox of a mismatched aspect.
        const forcedLetterbox = pw === 504 && ph === 704 && Math.abs(cropInfo.sw / cropInfo.sh - CARD_ASPECT) > 0.08;
        expect(forcedLetterbox).toBe(false);

        expect(check.ok).toBe(true);
        report.push({
          label: sample.label,
          layout: sample.layout,
          method: cropInfo.method,
          skipCrop: cropInfo.skipCrop,
          fullFrame: cropInfo.fullFrame,
          margins: { left: check.left, right: check.right, top: check.top, bottom: check.bottom },
          ok: check.ok,
          size: `${pw}x${ph}`,
        });
      }

      writeFileSync(join(OUT, 'repro-report.json'), JSON.stringify({ CROP_MARGIN, report }, null, 2));
      expect(report.every((r) => r.ok)).toBe(true);
      // Hand-held fill must keep the full frame (Jirachi owner case).
      const fill = report.find((r) => r.label === 'jirachi-hand-fill');
      expect(fill?.fullFrame || fill?.skipCrop).toBeTruthy();
    },
    120_000,
  );
});

function composeScene(cardPng: string, outJpg: string, layout: 'fill' | 'tilt' | 'fingers' | 'table') {
  const W = 390;
  const H = 844;
  let cardW: number;
  let x: number;
  let y: number;
  let rotate = 0;
  if (layout === 'fill') {
    cardW = W - 16;
    x = 8;
    y = Math.round((H - Math.round(cardW / CARD_ASPECT)) / 2) - 30;
  } else if (layout === 'tilt') {
    cardW = 300;
    x = 45;
    y = 160;
    rotate = 12;
  } else if (layout === 'fingers') {
    cardW = 320;
    x = 35;
    y = 140;
  } else {
    cardW = 280;
    x = 55;
    y = 200;
  }
  const cardH = Math.round(cardW / CARD_ASPECT);
  const scaled = join(WORK, `scaled-${layout}.png`);
  execFileSync('ffmpeg', ['-y', '-i', cardPng, '-vf', `scale=${cardW}:${cardH}`, scaled], { stdio: 'ignore' });

  const bgFilter = `color=c=0x2a3340:s=${W}x${H}:d=1,noise=alls=18:allf=t+u,eq=saturation=0.4`;
  let filter: string;
  if (rotate) {
    filter =
      `${bgFilter}[bg];` +
      `[1:v]format=rgba,rotate=${rotate}*PI/180:c=none:ow=rotw(${rotate}*PI/180):oh=roth(${rotate}*PI/180)[card];` +
      `[bg][card]overlay=${x}:${y}`;
  } else {
    filter = `${bgFilter}[bg];[1:v]format=rgba[card];[bg][card]overlay=${x}:${y}`;
  }
  if (layout === 'fingers' || layout === 'fill') {
    filter += `,drawbox=x=${x - 6}:y=${y + 80}:w=18:h=90:color=0xc4a484@0.85:t=fill`;
    filter += `,drawbox=x=${x + cardW - 10}:y=${y + 200}:w=16:h=70:color=0xc4a484@0.8:t=fill`;
  }

  execFileSync(
    'ffmpeg',
    ['-y', '-f', 'lavfi', '-i', bgFilter, '-i', scaled, '-filter_complex', filter, '-frames:v', '1', '-q:v', '3', outJpg],
    { stdio: 'ignore' },
  );

  const pad = rotate ? 30 : 0;
  return {
    W,
    H,
    card: {
      x0: Math.max(0, x - pad),
      y0: Math.max(0, y - pad),
      x1: Math.min(W, x + cardW + pad),
      y1: Math.min(H, y + cardH + pad),
    },
  };
}

function runDetectAndCrop(
  sourceJpg: string,
  geometry: { W: number; H: number; card: { x0: number; y0: number; x1: number; y1: number } },
  processedJpg: string,
) {
  const { W, H } = geometry;
  const scale = Math.min(1, 480 / Math.max(W, H));
  const dw = Math.max(16, Math.round(W * scale));
  const dh = Math.max(16, Math.round(H * scale));
  const smallPng = join(WORK, `detect-${dw}x${dh}.png`);
  const smallRaw = join(WORK, `detect-${dw}x${dh}.rgba`);
  execFileSync('ffmpeg', ['-y', '-i', sourceJpg, '-vf', `scale=${dw}:${dh}`, smallPng], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-y', '-i', smallPng, '-f', 'rawvideo', '-pix_fmt', 'rgba', smallRaw], { stdio: 'ignore' });
  const detected = detectCardQuad(grayFromRgba(new Uint8ClampedArray(readFileSync(smallRaw)), dw, dh));
  const crop = computeMarginCrop(W, H, detected.quad, CROP_MARGIN);
  const sx = crop.fullFrame ? 0 : crop.sx;
  const sy = crop.fullFrame ? 0 : crop.sy;
  const sw = crop.fullFrame ? W : crop.sw;
  const sh = crop.fullFrame ? H : crop.sh;
  execFileSync('ffmpeg', ['-y', '-i', sourceJpg, '-vf', `crop=${sw}:${sh}:${sx}:${sy}`, '-q:v', '3', processedJpg], {
    stdio: 'ignore',
  });
  return {
    sx,
    sy,
    sw,
    sh,
    fullFrame: crop.fullFrame || (sx === 0 && sy === 0 && sw === W && sh === H),
    method: detected.method,
    skipCrop: detected.skipCrop,
  };
}
