// On-device OCR. The engine is loaded the first time someone scans, not with the app.
// The photo is passed to a local worker. Language files may download once; the photo does not.

import type { BandPass, PreparedBands } from './preprocess';
import { parseCardOcr, type ParsedCardText } from './parseOcr';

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
      tessedit_pageseg_mode: '6',
      tessedit_char_whitelist: '',
    });
  }
  return (await reader.recognize(canvas)).data.text ?? '';
}

async function bestText(reader: Reader, passes: BandPass[], mode: 'number' | 'name'): Promise<string> {
  let best = '';
  let bestScore = -1;
  for (const pass of passes) {
    const text = await recognizeBand(reader, pass.canvas, mode);
    const score = mode === 'number' ? numberTextScore(text) : nameTextScore(text);
    if (score > bestScore) {
      best = text;
      bestScore = score;
    }
    // Good enough — stop early to keep scans snappy.
    if (mode === 'number' && score >= 8) break;
    if (mode === 'name' && score >= 10) break;
  }
  return best;
}

function numberTextScore(text: string) {
  if (/\d\s*[\/|]\s*\d/.test(text)) return 10;
  if (/\d{2,3}/.test(text)) return 4;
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
  const left = await bestText(reader, bands.numberLeft, 'number');
  const wide = fractionish(left) ? '' : await bestText(reader, bands.numberWide, 'number');
  const right = fractionish(left) || fractionish(wide) ? '' : await bestText(reader, bands.numberRight, 'number');
  progressListener?.('Reading the card name…');
  const nameText = await bestText(reader, bands.name, 'name');
  const numberText = [left, wide, right].filter(Boolean).join('\n');
  const read = { numberText, nameText };
  return { read, parsed: parseCardOcr(read) };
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
  return /\d\s*[\/|]\s*\d/.test(text);
}
