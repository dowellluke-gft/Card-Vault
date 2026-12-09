// On-device OCR. The engine is loaded the first time someone scans, not with the app.
// The photo is passed to a local worker. Language files may download once; the photo does not.

import type { BandPass, PreparedBands } from './preprocess';
import { prepareBandsFromCard, prepareBandsFromOriginalFrame } from './preprocess';
import { mergeParsedReads, parseCardOcr, parseStrength, type ParsedCardText } from './parseOcr';
import { snapToCatalogName } from './nameDictionary';

export interface OcrRead {
  numberText: string;
  nameText: string;
}

type Reader = {
  setParameters: (params: { tessedit_pageseg_mode?: string; tessedit_char_whitelist?: string }) => Promise<unknown>;
  recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string } }>;
  terminate: () => Promise<unknown>;
};

let workerPromise: Promise<Reader> | null = null;
let progressListener: ((message: string) => void) | null = null;

export function onReaderProgress(listener: ((message: string) => void) | null) {
  progressListener = listener;
}

async function getReader(): Promise<Reader> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return await createWorker('eng', 1, {
        logger: (m) => {
          const status = m.status ?? '';
          if (/loading|downloading|fetch/i.test(status)) {
            progressListener?.('Downloading the on-device reader… your photo stays on this device.');
          }
        },
      });
    })().then((worker) => worker as Reader);
  }
  try {
    return await workerPromise;
  } catch (err) {
    workerPromise = null;
    throw err;
  }
}

/** Read one canvas with number or name settings. */
async function recognizeBand(reader: Reader, canvas: HTMLCanvasElement, mode: 'number' | 'name'): Promise<string> {
  if (mode === 'number') {
    await reader.setParameters({
      tessedit_pageseg_mode: '6',
      tessedit_char_whitelist: '0123456789/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ',
    });
  } else {
    await reader.setParameters({
      tessedit_pageseg_mode: '7',
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz\'-. ',
    });
  }
  return (await reader.recognize(canvas)).data.text ?? '';
}

async function bestNumberText(reader: Reader, passes: BandPass[]): Promise<string> {
  let best = '';
  let bestScore = -1;
  for (const pass of passes) {
    const text = await recognizeBand(reader, pass.canvas, 'number');
    const score = numberTextScore(text);
    if (score > bestScore) {
      best = text;
      bestScore = score;
    }
    if (score >= 8) break;
  }
  return best;
}

/**
 * OCR every name preprocess variant, then pick the text that snaps best to the
 * catalog dictionary (or the cleanest letter score as a fallback).
 */
async function bestNameText(reader: Reader, passes: BandPass[]): Promise<string> {
  const texts: string[] = [];
  let bestRaw = '';
  let bestRawScore = -1;
  let bestSnap = '';
  let bestSnapScore = -1;

  for (const pass of passes) {
    const text = await recognizeBand(reader, pass.canvas, 'name');
    if (!text.trim()) continue;
    texts.push(text);
    const rawScore = nameTextScore(text);
    if (rawScore > bestRawScore) {
      bestRaw = text;
      bestRawScore = rawScore;
    }
    const snap = snapToCatalogName(text);
    if (snap && snap.score > bestSnapScore) {
      bestSnap = text;
      bestSnapScore = snap.score;
    }
    // Exact/high dictionary hit — stop early.
    if (snap && snap.score >= 0.92) break;
  }

  if (bestSnapScore >= 0.62) return bestSnap;
  // Join a few variants so parseCardOcr / dictionary can still salvage a token.
  if (texts.length > 1) return [bestRaw, ...texts.filter((t) => t !== bestRaw).slice(0, 3)].join('\n');
  return bestRaw;
}

function numberTextScore(text: string) {
  // Prefer real NNN/TTT fractions over lone stamp digits.
  if (/\d{2,3}\s*[\/|]\s*\d{2,3}/.test(text)) return 10;
  if (/\d\s*[\/|]\s*\d/.test(text)) return 8;
  if (/\d{2,3}/.test(text)) return 3;
  return text.trim().length ? 1 : 0;
}

function nameTextScore(text: string) {
  const letters = text.match(/[A-Za-zÀ-ÿ]/g)?.length ?? 0;
  if (letters >= 5) return 10;
  if (letters >= 3) return 5;
  return letters;
}

/**
 * Run several preprocess passes on the number and name bands and keep the texts
 * that parse into the strongest card fields.
 */
export async function readPreparedBands(bands: PreparedBands): Promise<{ read: OcrRead; parsed: ParsedCardText }> {
  const reader = await getReader();
  progressListener?.('Reading the card number…');
  const left = await bestNumberText(reader, bands.numberLeft);
  const wide = fractionish(left) ? '' : await bestNumberText(reader, bands.numberWide);
  const right = fractionish(left) || fractionish(wide) ? '' : await bestNumberText(reader, bands.numberRight);
  progressListener?.('Reading the card name…');
  const nameText = await bestNameText(reader, bands.name);
  const numberText = [left, wide, right].filter(Boolean).join('\n');
  const read = { numberText, nameText };
  return { read, parsed: parseCardOcr(read) };
}

/**
 * OCR both the processed crop and the original photo (generous bottom-third /
 * top name bands), then merge. Prefer real NNN/TTT (e.g. 052/128) over NN/30 stamps.
 * Mis-cropped flats still recover the number from the raw frame.
 */
export async function readProcessedAndOriginal(
  processed: HTMLCanvasElement,
  original: HTMLCanvasElement,
): Promise<{ read: OcrRead; parsed: ParsedCardText; from: 'processed' | 'original' | 'merged' }> {
  progressListener?.('Reading the processed crop…');
  const proc = await readPreparedBands(prepareBandsFromCard(processed));
  progressListener?.('Reading the original photo (bottom strip)…');
  // Generous bottom-third on the original — not card-normalized bands that miss
  // when the letterboxed phone frame does not fill 63:88 with the card.
  const orig = await readPreparedBands(prepareBandsFromOriginalFrame(original));
  if (parseStrength(proc.parsed) === 0 && parseStrength(orig.parsed) === 0) {
    return { ...proc, from: 'processed' };
  }
  if (parseStrength(orig.parsed) > parseStrength(proc.parsed) + 2) {
    return { ...orig, from: 'original' };
  }
  if (parseStrength(proc.parsed) > parseStrength(orig.parsed) + 2) {
    return { ...proc, from: 'processed' };
  }
  const parsed = mergeParsedReads(proc.parsed, orig.parsed);
  return {
    read: {
      numberText: [proc.read.numberText, orig.read.numberText].filter(Boolean).join('\n'),
      nameText: [proc.read.nameText, orig.read.nameText].filter(Boolean).join('\n'),
    },
    parsed,
    from: 'merged',
  };
}

/** Legacy single-crop reader used by older tests. */
export async function readCardCrops(crops: {
  number: HTMLCanvasElement;
  numberWide: HTMLCanvasElement;
  name: HTMLCanvasElement;
}): Promise<OcrRead> {
  const reader = await getReader();
  progressListener?.('Reading the card number…');
  const numberText = await recognizeBand(reader, crops.number, 'number');
  const wide = fractionish(numberText) ? '' : await recognizeBand(reader, crops.numberWide, 'number');
  progressListener?.('Reading the card name…');
  const nameText = await recognizeBand(reader, crops.name, 'name');
  return { numberText: `${numberText}\n${wide}`, nameText };
}

export async function releaseReader() {
  const pending = workerPromise;
  workerPromise = null;
  progressListener = null;
  if (!pending) return;
  try {
    const reader = await pending;
    await reader.terminate();
  } catch {
    /* already failed to start */
  }
}

function fractionish(text: string) {
  return /\d{2,3}\s*[\/|]\s*\d{2,3}/.test(text) || /\d\s*[\/|]\s*\d/.test(text);
}
