// Find the card in a photo as four corners. Works on a luma buffer so tests can run without a DOM.

import { CARD_ASPECT, clamp01, fullFrameQuad, orderQuad, type Point, type Quad } from './geometry';

export interface GrayImage {
  width: number;
  height: number;
  /** One byte per pixel, length width*height. */
  data: Uint8ClampedArray | Uint8Array;
}

export interface DetectResult {
  quad: Quad;
  /** 0–1 how sure we are this is a card on a contrasting background. */
  confidence: number;
  method: 'mask' | 'full';
}

/** Prefer a slightly loose crop over clipping the name/HP band or border. */
const OUTSET = 0.045;
const AABB_PAD = 0.055;

/**
 * Brightness segmentation against a dark (or light) border, then four extreme points
 * of the largest blob. Falls back to a padded AABB when the quad looks wrong, then
 * the full frame when the photo is already a tight crop.
 */
export function detectCardQuad(gray: GrayImage): DetectResult {
  const { width: w, height: h, data } = gray;
  if (w < 16 || h < 16) return { quad: fullFrameQuad(), confidence: 0, method: 'full' };

  const border = sampleBorder(data, w, h);
  const darkBg = border.mean < 110;
  const threshold = darkBg ? border.mean + Math.max(28, border.std * 1.2) : border.mean - Math.max(28, border.std * 1.2);

  const mask = new Uint8Array(w * h);
  let on = 0;
  for (let i = 0; i < data.length; i++) {
    const hit = darkBg ? data[i] >= threshold : data[i] <= threshold;
    if (hit) {
      mask[i] = 1;
      on++;
    }
  }
  const fill = on / (w * h);
  // A card that already fills the frame, or a failed mask, should not invent corners.
  if (fill < 0.08 || fill > 0.92) return { quad: fullFrameQuad(), confidence: fill > 0.85 ? 0.4 : 0.1, method: 'full' };

  const blob = largestBlob(mask, w, h);
  if (!blob || blob.count / (w * h) < 0.08) {
    return { quad: fullFrameQuad(), confidence: 0.15, method: 'full' };
  }

  const extreme = extremeCorners(mask, w, h, blob);
  const expanded = expandCorners(extreme, OUTSET, w, h);
  const extremeQuad = orderQuad(expanded.map((p) => ({ x: clamp01(p.x / (w - 1)), y: clamp01(p.y / (h - 1)) })));
  const extremeOk = isPlausibleCardQuad(extreme, w, h) && isPlausibleNormArea(quadArea(extremeQuad));

  if (extremeOk) {
    const area = quadArea(extremeQuad);
    const conf = Math.max(0.25, Math.min(0.95, 0.4 + (1 - Math.abs(area - 0.5)) * 0.35 + (1 - Math.abs(fill - 0.45)) * 0.2));
    return { quad: extremeQuad, confidence: conf, method: 'mask' };
  }

  // Extreme corners clipped a glare spike or cut into the card — use a looser AABB with margin.
  const aabb = aabbCorners(blob, AABB_PAD, w, h);
  const aabbQuadNorm = orderQuad(aabb.map((p) => ({ x: clamp01(p.x / (w - 1)), y: clamp01(p.y / (h - 1)) })));
  if (isPlausibleNormArea(quadArea(aabbQuadNorm))) {
    const area = quadArea(aabbQuadNorm);
    const conf = Math.max(0.2, Math.min(0.8, 0.3 + (1 - Math.abs(area - 0.5)) * 0.3));
    return { quad: aabbQuadNorm, confidence: conf, method: 'mask' };
  }

  return { quad: fullFrameQuad(), confidence: 0.12, method: 'full' };
}

/** True when a pixel-space quad looks like a Pokémon card (loose on purpose). */
export function isPlausibleCardQuad(corners: Point[], width: number, height: number): boolean {
  if (corners.length !== 4 || width < 1 || height < 1) return false;
  const [tl, tr, br, bl] = orderQuad(corners);
  const topW = dist(tl, tr);
  const botW = dist(bl, br);
  const leftH = dist(tl, bl);
  const rightH = dist(tr, br);
  const avgW = (topW + botW) / 2;
  const avgH = (leftH + rightH) / 2;
  if (avgW < 8 || avgH < 8) return false;
  const aspect = avgW / avgH;
  const ratio = aspect / CARD_ASPECT;
  // Prefer slightly wrong aspect over rejecting a usable crop; only bail on extremes.
  if (ratio < 0.55 || ratio > 1.55) return false;
  // Reject wildly skewed quads (one side collapsed).
  if (Math.min(topW, botW) / Math.max(topW, botW) < 0.45) return false;
  if (Math.min(leftH, rightH) / Math.max(leftH, rightH) < 0.45) return false;
  return true;
}

function isPlausibleNormArea(area: number) {
  return area >= 0.1 && area <= 0.9;
}

function sampleBorder(data: Uint8Array | Uint8ClampedArray, w: number, h: number) {
  const samples: number[] = [];
  const band = Math.max(2, Math.floor(Math.min(w, h) * 0.04));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < band || y < band || x >= w - band || y >= h - band) samples.push(data[y * w + x]);
    }
  }
  const mean = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
  let varSum = 0;
  for (const s of samples) varSum += (s - mean) ** 2;
  return { mean, std: Math.sqrt(varSum / Math.max(1, samples.length)) };
}

interface BlobInfo {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  count: number;
  label: number;
}

/** 4-connected flood fill; returns the largest component. */
function largestBlob(mask: Uint8Array, w: number, h: number): BlobInfo | null {
  const labels = new Int32Array(w * h);
  let next = 1;
  let best: BlobInfo | null = null;
  const stack: number[] = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i] || labels[i]) continue;
      const label = next++;
      let count = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      stack.length = 0;
      stack.push(i);
      labels[i] = label;
      while (stack.length) {
        const cur = stack.pop()!;
        const cx = cur % w;
        const cy = (cur / w) | 0;
        count++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        const neighbors = [cur - 1, cur + 1, cur - w, cur + w];
        for (const n of neighbors) {
          if (n < 0 || n >= mask.length) continue;
          const nx = n % w;
          const ny = (n / w) | 0;
          if (Math.abs(nx - cx) + Math.abs(ny - cy) !== 1) continue;
          if (!mask[n] || labels[n]) continue;
          labels[n] = label;
          stack.push(n);
        }
      }
      if (!best || count > best.count) best = { minX, minY, maxX, maxY, count, label };
    }
  }
  return best;
}

/** Four extremes of the blob (TL/TR/BR/BL style via x±y). */
function extremeCorners(mask: Uint8Array, w: number, _h: number, blob: BlobInfo): Point[] {
  void _h;
  let tl = { x: blob.minX, y: blob.minY, s: Infinity };
  let tr = { x: blob.maxX, y: blob.minY, s: -Infinity };
  let br = { x: blob.maxX, y: blob.maxY, s: -Infinity };
  let bl = { x: blob.minX, y: blob.maxY, s: Infinity };

  for (let y = blob.minY; y <= blob.maxY; y++) {
    for (let x = blob.minX; x <= blob.maxX; x++) {
      if (!mask[y * w + x]) continue;
      const sum = x + y;
      const diff = x - y;
      if (sum < tl.s) tl = { x, y, s: sum };
      if (diff > tr.s) tr = { x, y, s: diff };
      if (sum > br.s) br = { x, y, s: sum };
      if (diff < bl.s) bl = { x, y, s: diff };
    }
  }

  return [
    { x: tl.x, y: tl.y },
    { x: tr.x, y: tr.y },
    { x: br.x, y: br.y },
    { x: bl.x, y: bl.y },
  ];
}

/** Push corners outward from the centroid so the warp keeps the printed border + a small margin. */
function expandCorners(corners: Point[], outset: number, w: number, h: number): Point[] {
  const cx = corners.reduce((s, p) => s + p.x, 0) / corners.length;
  const cy = corners.reduce((s, p) => s + p.y, 0) / corners.length;
  return corners.map((p) => ({
    x: Math.max(0, Math.min(w - 1, p.x + (p.x - cx) * outset)),
    y: Math.max(0, Math.min(h - 1, p.y + (p.y - cy) * outset)),
  }));
}

/** Axis-aligned box around the blob with padding — safer than a clipped extreme-corner quad. */
function aabbCorners(blob: BlobInfo, padFrac: number, w: number, h: number): Point[] {
  const bw = Math.max(1, blob.maxX - blob.minX);
  const bh = Math.max(1, blob.maxY - blob.minY);
  const padX = bw * padFrac + 2;
  const padY = bh * padFrac + 2;
  const minX = Math.max(0, blob.minX - padX);
  const minY = Math.max(0, blob.minY - padY);
  const maxX = Math.min(w - 1, blob.maxX + padX);
  const maxY = Math.min(h - 1, blob.maxY + padY);
  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
}

function dist(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function quadArea(quad: Quad) {
  // Shoelace on unit square coords.
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = quad[i];
    const q = quad[(i + 1) % 4];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** Build a GrayImage from RGBA ImageData-like bytes. */
export function grayFromRgba(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): GrayImage {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; j < data.length; i += 4, j++) {
    data[j] = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) | 0;
  }
  return { width, height, data };
}
