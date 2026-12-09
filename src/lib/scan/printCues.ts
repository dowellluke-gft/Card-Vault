// Cheap visual cues from the flattened photo: set-symbol hash, reverse-holo border
// glitter, art sparkle (holo), and oversize aspect for jumbo cards.

import { averageHashFromImageData, colorHistogram, hammingHex, histDistance } from './artHash';
import { ART_CROP, BORDER_CROP, SET_SYMBOL_CROP, cropPixels } from './crops';

export interface PrintCues {
  /** Likely reverse holo (foil texture on the border). */
  reverseLikely: boolean;
  /** Likely holofoil art (high local contrast / sparkle in the art window). */
  holoLikely: boolean;
  /** Photo aspect looks jumbo / oversize rather than 63:88. */
  jumboLikely: boolean;
  /** 0–1 sparkle score in the art window. */
  artSparkle: number;
  /** 0–1 foil score on the top border. */
  borderFoil: number;
}

export interface SymbolSignature {
  hash: string;
  hist: number[];
}

const symbolCache = new Map<string, Promise<SymbolSignature | null>>();

/** Read print cues from a flattened card canvas. */
export function printCuesFromCanvas(canvas: HTMLCanvasElement): PrintCues {
  const w = canvas.width;
  const h = canvas.height;
  const aspect = w / Math.max(1, h);
  const jumboLikely = aspect > 0.85 || aspect < 0.55;

  const border = sampleRect(canvas, BORDER_CROP);
  const art = sampleRect(canvas, ART_CROP);
  const borderFoil = foilScore(border);
  const artSparkle = foilScore(art);

  return {
    reverseLikely: borderFoil >= 0.22 && borderFoil > artSparkle * 0.85,
    holoLikely: artSparkle >= 0.28 && !jumboLikely,
    jumboLikely,
    artSparkle,
    borderFoil,
  };
}

/** Average-hash the tiny set-symbol crop from the flattened photo. */
export function setSymbolSignatureFromCanvas(canvas: HTMLCanvasElement): SymbolSignature {
  const crop = cropPixels(canvas.width, canvas.height, SET_SYMBOL_CROP);
  const tmp = document.createElement('canvas');
  tmp.width = 32;
  tmp.height = 32;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { hash: '0'.repeat(16), hist: new Array(12).fill(0) };
  ctx.drawImage(canvas, crop.x, crop.y, crop.w, crop.h, 0, 0, 32, 32);
  const image = ctx.getImageData(0, 0, 32, 32);
  return { hash: averageHashFromImageData(image.data, 32, 32), hist: colorHistogram(image.data) };
}

export async function setSymbolSignatureFromUrl(url: string): Promise<SymbolSignature | null> {
  let pending = symbolCache.get(url);
  if (!pending) {
    pending = loadSymbol(url);
    symbolCache.set(url, pending);
  }
  return pending;
}

export function clearSymbolSignatureCache() {
  symbolCache.clear();
}

/** 1 = same symbol, 0 = unrelated. */
export function symbolSimilarity(a: SymbolSignature, b: SymbolSignature): number {
  const hashScore = 1 - hammingHex(a.hash, b.hash) / 64;
  const colorScore = 1 - histDistance(a.hist, b.hist);
  return Math.max(0, Math.min(1, hashScore * 0.75 + colorScore * 0.25));
}

/**
 * Score how well a catalog variant label matches the photo cues.
 * Higher is better; used only as a soft ranking nudge.
 */
export function variantCueScore(
  variantKey: string,
  variantLabel: string,
  cues: PrintCues | null | undefined,
  parsedPromo: boolean,
): number {
  if (!cues) return 0;
  const key = variantKey.toLowerCase();
  const label = variantLabel.toLowerCase();
  let score = 0;
  const isReverse = key.startsWith('reverse') || label.includes('reverse');
  const isHolo = (key.includes('holo') || label.includes('holo')) && !isReverse;
  const isNormal = key === 'normal' || label === 'normal';
  const isPromo = key.includes('promo') || label.includes('promo') || key.includes('stamp') || label.includes('stamp');
  const isJumbo = key.includes('jumbo') || label.includes('jumbo') || key.includes('oversize');

  if (cues.reverseLikely && isReverse) score += 0.18;
  if (cues.holoLikely && isHolo) score += 0.16;
  // Flat / ambiguous photos: prefer Normal so Reverse does not win by default.
  if (!cues.reverseLikely && !cues.holoLikely && isNormal) score += 0.14;
  if (!cues.reverseLikely && isReverse) score -= 0.06;
  if (cues.reverseLikely && isNormal) score -= 0.06;
  if (cues.holoLikely && isNormal) score -= 0.04;
  if (parsedPromo && isPromo) score += 0.15;
  if (!parsedPromo && isPromo) score -= 0.06;
  if (cues.jumboLikely && isJumbo) score += 0.2;
  if (!cues.jumboLikely && isJumbo) score -= 0.12;
  return score;
}

async function loadSymbol(url: string): Promise<SymbolSignature | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 32;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0, 32, 32);
      const image = ctx.getImageData(0, 0, 32, 32);
      return { hash: averageHashFromImageData(image.data, 32, 32), hist: colorHistogram(image.data) };
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

function sampleRect(canvas: HTMLCanvasElement, rect: { x: number; y: number; w: number; h: number }) {
  const crop = cropPixels(canvas.width, canvas.height, rect);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return new Uint8ClampedArray(0);
  return ctx.getImageData(crop.x, crop.y, crop.w, crop.h).data;
}

/** Local luminance variance / bright speckles — proxy for foil glitter. */
function foilScore(data: Uint8ClampedArray): number {
  if (data.length < 16) return 0;
  const lum: number[] = [];
  for (let i = 0; i < data.length; i += 4) {
    lum.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }
  const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
  let varSum = 0;
  let bright = 0;
  for (const v of lum) {
    varSum += (v - mean) ** 2;
    if (v > mean + 40) bright++;
  }
  const std = Math.sqrt(varSum / lum.length) / 128;
  const sparkle = bright / lum.length;
  return Math.max(0, Math.min(1, std * 0.55 + sparkle * 1.4));
}
