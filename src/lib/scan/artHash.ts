// Tiny perceptual hash + coarse color histogram for ranking already-narrowed candidates.
// Thumbnails are fetched only for a short list — never a full-set download.

import { ART_CROP, cropPixels } from './crops';

/** 64-bit average hash as a hex string. */
export function averageHashFromImageData(data: Uint8ClampedArray, width: number, height: number): string {
  const size = 8;
  const samples = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = Math.min(width - 1, Math.floor(((x + 0.5) / size) * width));
      const sy = Math.min(height - 1, Math.floor(((y + 0.5) / size) * height));
      const i = (sy * width + sx) * 4;
      samples[y * size + x] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
  }
  let sum = 0;
  for (const v of samples) sum += v;
  const avg = sum / samples.length;
  let bits = 0n;
  for (let i = 0; i < samples.length; i++) if (samples[i] >= avg) bits |= 1n << BigInt(i);
  return bits.toString(16).padStart(16, '0');
}

export function hammingHex(a: string, b: string): number {
  try {
    let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
    let n = 0;
    while (x) {
      n += Number(x & 1n);
      x >>= 1n;
    }
    return n;
  } catch {
    return 64;
  }
}

/** 12-bin coarse RGB histogram, L1-normalized. */
export function colorHistogram(data: Uint8ClampedArray): number[] {
  const bins = new Array<number>(12).fill(0);
  const pixels = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] >> 6;
    const g = data[i + 1] >> 6;
    const b = data[i + 2] >> 6;
    bins[r] += 1;
    bins[4 + g] += 1;
    bins[8 + b] += 1;
  }
  return bins.map((n) => n / Math.max(1, pixels));
}

export function histDistance(a: number[], b: number[]): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return d / 2;
}

export function artSignatureFromCanvas(canvas: HTMLCanvasElement): { hash: string; hist: number[] } {
  const crop = cropPixels(canvas.width, canvas.height, ART_CROP);
  const tmp = document.createElement('canvas');
  tmp.width = 64;
  tmp.height = 64;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { hash: '0'.repeat(16), hist: new Array(12).fill(0) };
  ctx.drawImage(canvas, crop.x, crop.y, crop.w, crop.h, 0, 0, 64, 64);
  const image = ctx.getImageData(0, 0, 64, 64);
  return { hash: averageHashFromImageData(image.data, 64, 64), hist: colorHistogram(image.data) };
}

/** Lazy cache of catalog thumbnail signatures so typeahead re-ranks stay cheap. */
const signatureCache = new Map<string, Promise<{ hash: string; hist: number[] } | null>>();

export async function artSignatureFromUrl(url: string): Promise<{ hash: string; hist: number[] } | null> {
  let pending = signatureCache.get(url);
  if (!pending) {
    pending = loadArtSignature(url);
    signatureCache.set(url, pending);
  }
  return pending;
}

/** Test helper — clear the in-memory thumbnail hash cache. */
export function clearArtSignatureCache() {
  signatureCache.clear();
}

async function loadArtSignature(url: string): Promise<{ hash: string; hist: number[] } | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      // Catalog thumbs are full-card; the probe uses ART_CROP. Hashing the full
      // thumb at 64² is still discriminative enough for a short candidate list.
      ctx.drawImage(bitmap, 0, 0, 64, 64);
      const drawn = ctx.getImageData(0, 0, 64, 64);
      return { hash: averageHashFromImageData(drawn.data, 64, 64), hist: colorHistogram(drawn.data) };
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}
/** 1 = identical art signature, 0 = unrelated. */
export function artSimilarity(
  a: { hash: string; hist: number[] },
  b: { hash: string; hist: number[] },
): number {
  const hashScore = 1 - hammingHex(a.hash, b.hash) / 64;
  const colorScore = 1 - histDistance(a.hist, b.hist);
  return Math.max(0, Math.min(1, hashScore * 0.65 + colorScore * 0.35));
}
