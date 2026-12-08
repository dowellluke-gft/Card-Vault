// Manual accuracy check against real TCGdex scans. Skipped unless OCR_LIVE=1
// (it downloads the card image and the English OCR model).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorker } from 'tesseract.js';
import { describe, expect, it } from 'vitest';
import { NAME_CROP, NUMBER_CROP, cropPixels } from './crops';
import { rankMatches, type MatchCard } from './match';
import { parseCardOcr } from './parseOcr';

const live = !!process.env.OCR_LIVE;

interface Sample {
  id: string;
  label: string;
  /** When set, a white wash is laid over the number band to imitate holo glare. */
  glare?: boolean;
}

describe.skipIf(!live)('live card OCR', () => {
  it(
    'reads clean TCGdex scans and reports glare and non-English limits',
    async () => {
      const set = await (await fetch('https://api.tcgdex.net/v2/en/sets/sv03.5')).json();
      const cards: MatchCard[] = set.cards.map((card: { id: string; localId: string; name: string; image?: string }) => ({
        setId: set.id,
        setName: set.name,
        official: set.cardCount.official,
        total: set.cardCount.total,
        cardId: card.id,
        localId: card.localId,
        name: card.name,
        image: card.image,
      }));
      const samples: Sample[] = [
        { id: 'sv03.5-025', label: 'Pikachu 025/165' },
        { id: 'sv03.5-083', label: "Farfetch'd 083/165" },
        { id: 'sv03.5-183', label: 'Charizard ex 183/165' },
        { id: 'sv03.5-025', label: 'Pikachu with number-band glare', glare: true },
      ];
      const worker = await createWorker('eng', 1, { cachePath: tmpdir() });
      const report: unknown[] = [];
      try {
        for (const sample of samples) {
          const card = cards.find((c) => c.cardId === sample.id);
          if (!card?.image) throw new Error(`missing image for ${sample.id}`);
          const read = await ocrCrops(worker, `${card.image}/high.webp`, !!sample.glare);
          const parsed = parseCardOcr(read);
          const ranked = rankMatches(parsed, cards);
          const top = ranked.matches[0];
          report.push({
            label: sample.label,
            numberText: read.numberText.replace(/\s+/g, ' ').trim(),
            nameText: read.nameText.replace(/\s+/g, ' ').trim(),
            parsed: { number: parsed.number, total: parsed.total, prefix: parsed.prefix, name: parsed.name },
            confidence: ranked.confidence,
            top: top ? { id: top.card.cardId, name: top.card.name, localId: top.card.localId, score: top.score } : null,
            hit: top?.card.cardId === card.cardId,
          });
        }
      } finally {
        await worker.terminate();
      }
      console.log(JSON.stringify(report, null, 2));
      const clean = report.filter((row) => !(row as { label: string }).label.includes('glare')) as { hit: boolean }[];
      expect(clean.filter((row) => row.hit).length).toBeGreaterThanOrEqual(2);
    },
    180_000,
  );
});

async function ocrCrops(worker: Awaited<ReturnType<typeof createWorker>>, url: string, glare: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'cv-ocr-'));
  const webp = join(dir, 'card.webp');
  const png = join(dir, 'card.png');
  writeFileSync(webp, Buffer.from(await (await fetch(url)).arrayBuffer()));
  const wash = glare ? ',drawbox=x=0:y=ih*0.78:w=iw*0.7:h=ih*0.2:color=white@0.72:t=fill' : '';
  execFileSync('ffmpeg', ['-y', '-i', webp, '-vf', `format=yuv420p${wash}`, png], { stdio: 'ignore' });
  const probe = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', png],
    { encoding: 'utf8' },
  );
  const [width, height] = probe.trim().split('x').map(Number);
  const number = cropPixels(width, height, NUMBER_CROP);
  const name = cropPixels(width, height, NAME_CROP);
  const numberPng = join(dir, 'number.png');
  const namePng = join(dir, 'name.png');
  const prep = 'format=gray,eq=contrast=1.6:brightness=0.06';
  execFileSync('ffmpeg', ['-y', '-i', png, '-vf', `crop=${number.w}:${number.h}:${number.x}:${number.y},scale=iw*3:ih*3,${prep}`, numberPng], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-y', '-i', png, '-vf', `crop=${name.w}:${name.h}:${name.x}:${name.y},scale=iw*2:ih*2,${prep}`, namePng], { stdio: 'ignore' });
  const numberText = (await worker.recognize(numberPng)).data.text ?? '';
  const nameText = (await worker.recognize(namePng)).data.text ?? '';
  return { numberText, nameText };
}
