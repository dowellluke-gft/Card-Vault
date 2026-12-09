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
  method: 'mask' | 'full' | 'aabb';
  /** True when a perspective warp is justified (clear skew + strong card geometry). */
  warpWorthy: boolean;
  /** True when the photo is already a near-card crop — skip cropping. */
  skipCrop: boolean;
}

/**
 * Prefer a loose crop over clipping the name/HP band or the bottom number strip
 * (set symbol, NNN/TTT, regulation mark). Bottom/top need more pad than the sides
 * because those printed bands are darker than the art and fall out of the blob.
 */
const OUTSET = 0.08;
const OUTSET_Y = 0.12;
const AABB_PAD_X = 0.1;
const AABB_PAD_Y = 0.14;

/**
 * Brightness segmentation against a dark (or light) border, then four extreme points
 * of the largest blob. Falls back to a padded AABB when the quad looks wrong, then
 * the full frame when the photo is already a tight crop.
 *
 * Conservative by default: fingers / glare spikes must not invent warped corners.
 */
export function detectCardQuad(gray: GrayImage): DetectResult {
  const { width: w, height: h, data } = gray;
  if (w < 16 || h < 16) {
    return { quad: fullFrameQuad(), confidence: 0, method: 'full', warpWorthy: false, skipCrop: true };
  }

  const frameAspect = w / h;
  const frameAspectRatio = frameAspect / CARD_ASPECT;
  // Photo already looks like a card and fills the frame — leave it alone.
  if (frameAspectRatio >= 0.85 && frameAspectRatio <= 1.18) {
    // Still try mask; if fill is huge, skip crop entirely.
  }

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

  // Card already fills most of the frame (or mask failed) — keep the whole photo.
  // Hand-held shots that nearly fill the phone frame must never get a tight AABB crop.
  if (fill < 0.08 || fill > 0.78) {
    const skipCrop = fill > 0.58 || (frameAspectRatio >= 0.85 && frameAspectRatio <= 1.18 && fill > 0.45);
    return {
      quad: fullFrameQuad(),
      confidence: fill > 0.85 ? 0.35 : 0.1,
      method: 'full',
      warpWorthy: false,
      skipCrop: skipCrop || fill > 0.78,
    };
  }

  const blob = largestBlob(mask, w, h);
  if (!blob || blob.count / (w * h) < 0.08) {
    return { quad: fullFrameQuad(), confidence: 0.15, method: 'full', warpWorthy: false, skipCrop: true };
  }

  const blobArea = blob.count / (w * h);
  const extreme = extremeCorners(mask, w, h, blob);
  // Reject extremes that sit on the image border — often a finger or background corner.
  if (touchesFrameEdge(extreme, w, h) && blobArea < 0.55) {
    // Fall through to AABB / full rather than trusting a finger corner.
  }

  const expanded = expandCornersAsymmetric(extreme, OUTSET, OUTSET_Y, w, h);
  const extremeQuad = orderQuad(expanded.map((p) => ({ x: clamp01(p.x / (w - 1)), y: clamp01(p.y / (h - 1)) })));
  const quality = assessQuad(expanded, w, h, blobArea);

  if (quality.ok && quality.area >= 0.25 && !touchesFrameEdge(expanded, w, h)) {
    const conf = Math.max(
      0.25,
      Math.min(0.95, 0.35 + quality.aspectScore * 0.25 + quality.angleScore * 0.25 + (1 - Math.abs(fill - 0.45)) * 0.15),
    );
    // Large / near-edge cards — keep full frame rather than risk clipping any side.
    if (nearFrameBottom(expanded, h) || nearFrameSide(expanded, w) || quality.area >= 0.62) {
      return {
        quad: fullFrameQuad(),
        confidence: conf * 0.85,
        method: 'full',
        warpWorthy: false,
        skipCrop: true,
      };
    }
    return {
      quad: extremeQuad,
      confidence: conf,
      method: 'mask',
      warpWorthy: quality.warpWorthy && conf >= 0.7,
      skipCrop: false,
    };
  }

  // Extreme corners clipped a glare spike / finger — use a looser AABB with extra top/bottom margin.
  const aabb = aabbCorners(blob, AABB_PAD_X, AABB_PAD_Y, w, h);
  const aabbQuadNorm = orderQuad(aabb.map((p) => ({ x: clamp01(p.x / (w - 1)), y: clamp01(p.y / (h - 1)) })));
  const aabbArea = quadArea(aabbQuadNorm);
  if (aabbArea >= 0.2 && aabbArea <= 0.98) {
    const aabbQuality = assessQuad(aabb, w, h, blobArea);
    // Near-full AABB, near-card frame, or any edge hugging the frame → keep the whole photo.
    if (
      aabbArea >= 0.62 ||
      nearFrameBottom(aabb, h) ||
      nearFrameSide(aabb, w) ||
      (aabbArea >= 0.55 && frameAspectRatio >= 0.85 && frameAspectRatio <= 1.18)
    ) {
      return {
        quad: fullFrameQuad(),
        confidence: 0.3,
        method: 'full',
        warpWorthy: false,
        skipCrop: true,
      };
    }
    return {
      quad: aabbQuadNorm,
      confidence: Math.max(0.2, Math.min(0.75, 0.28 + aabbQuality.aspectScore * 0.25)),
      method: 'aabb',
      warpWorthy: false,
      skipCrop: false,
    };
  }

  const skipCrop = frameAspectRatio >= 0.85 && frameAspectRatio <= 1.18;
  return { quad: fullFrameQuad(), confidence: 0.12, method: 'full', warpWorthy: false, skipCrop };
}

export interface QuadAssessment {
  ok: boolean;
  area: number;
  aspectScore: number;
  angleScore: number;
  skew: number;
  warpWorthy: boolean;
}

/** Score how card-like a pixel-space quad is. Used by detect + flatten. */
export function assessQuad(corners: Point[], width: number, height: number, blobArea = 0): QuadAssessment {
  if (corners.length !== 4 || width < 1 || height < 1) {
    return { ok: false, area: 0, aspectScore: 0, angleScore: 0, skew: 1, warpWorthy: false };
  }
  const [tl, tr, br, bl] = orderQuad(corners);
  const topW = dist(tl, tr);
  const botW = dist(bl, br);
  const leftH = dist(tl, bl);
  const rightH = dist(tr, br);
  const avgW = (topW + botW) / 2;
  const avgH = (leftH + rightH) / 2;
  if (avgW < 8 || avgH < 8) {
    return { ok: false, area: 0, aspectScore: 0, angleScore: 0, skew: 1, warpWorthy: false };
  }
  const aspect = avgW / avgH;
  const ratio = aspect / CARD_ASPECT;
  const aspectScore = Math.max(0, 1 - Math.abs(Math.log(ratio)) / Math.log(1.45));
  const sideOk =
    Math.min(topW, botW) / Math.max(topW, botW) >= 0.55 &&
    Math.min(leftH, rightH) / Math.max(leftH, rightH) >= 0.55;
  const angles = [angleAt(tl, bl, tr), angleAt(tr, tl, br), angleAt(br, tr, bl), angleAt(bl, br, tl)];
  const angleDev = angles.reduce((s, a) => s + Math.abs(a - Math.PI / 2), 0) / angles.length;
  const angleScore = Math.max(0, 1 - angleDev / (Math.PI / 3));
  const skew = Math.max(Math.abs(topW - botW) / Math.max(topW, botW), Math.abs(leftH - rightH) / Math.max(leftH, rightH));
  const norm = orderQuad(corners.map((p) => ({ x: clamp01(p.x / (width - 1)), y: clamp01(p.y / (height - 1)) })));
  const area = quadArea(norm);
  const ok = ratio >= 0.7 && ratio <= 1.4 && sideOk && angleScore >= 0.45 && area >= 0.18 && area <= 0.92;
  // Warp only for a clear perspective trapezoid that is still ~63:88 and not the full frame.
  // Near-full quads and gentle rectangles must never stretch a flat phone photo.
  const aspectTight = ratio >= 0.82 && ratio <= 1.22;
  const notFullFrame = area >= 0.18 && area <= 0.82;
  const warpWorthy =
    ok &&
    aspectTight &&
    notFullFrame &&
    skew >= 0.12 &&
    angleScore >= 0.65 &&
    aspectScore >= 0.62 &&
    (blobArea >= 0.22 || area >= 0.22);
  return { ok, area, aspectScore, angleScore, skew, warpWorthy };
}

/** True when a pixel-space quad looks like a Pokémon card (loose on purpose). */
export function isPlausibleCardQuad(corners: Point[], width: number, height: number): boolean {
  return assessQuad(corners, width, height).ok;
}

function touchesFrameEdge(corners: Point[], w: number, h: number) {
  const margin = Math.max(2, Math.round(Math.min(w, h) * 0.012));
  return corners.some((p) => p.x <= margin || p.y <= margin || p.x >= w - 1 - margin || p.y >= h - 1 - margin);
}

function angleAt(vertex: Point, a: Point, b: Point) {
  const v1x = a.x - vertex.x;
  const v1y = a.y - vertex.y;
  const v2x = b.x - vertex.x;
  const v2y = b.y - vertex.y;
  const dot = v1x * v2x + v1y * v2y;
  const n1 = Math.hypot(v1x, v1y) || 1;
  const n2 = Math.hypot(v2x, v2y) || 1;
  const cos = Math.max(-1, Math.min(1, dot / (n1 * n2)));
  return Math.acos(cos);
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

/** Push corners outward from the centroid; more vertical pad so name/number bands survive. */
function expandCornersAsymmetric(corners: Point[], outsetX: number, outsetY: number, w: number, h: number): Point[] {
  const cx = corners.reduce((s, p) => s + p.x, 0) / corners.length;
  const cy = corners.reduce((s, p) => s + p.y, 0) / corners.length;
  return corners.map((p) => ({
    x: Math.max(0, Math.min(w - 1, p.x + (p.x - cx) * outsetX)),
    y: Math.max(0, Math.min(h - 1, p.y + (p.y - cy) * outsetY)),
  }));
}

/** Axis-aligned box around the blob with padding — safer than a clipped extreme-corner quad. */
function aabbCorners(blob: BlobInfo, padFracX: number, padFracY: number, w: number, h: number): Point[] {
  const bw = Math.max(1, blob.maxX - blob.minX);
  const bh = Math.max(1, blob.maxY - blob.minY);
  const padX = bw * padFracX + 2;
  // Extra bottom pad: the collector-number strip is darker than the art and often exits the blob.
  const padTop = bh * padFracY + 2;
  const padBottom = bh * Math.max(padFracY, 0.14) + 4;
  const minX = Math.max(0, blob.minX - padX);
  const minY = Math.max(0, blob.minY - padTop);
  const maxX = Math.min(w - 1, blob.maxX + padX);
  const maxY = Math.min(h - 1, blob.maxY + padBottom);
  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
}

/** True when any corner sits near the bottom of the frame (number strip at risk). */
function nearFrameBottom(corners: Point[], h: number) {
  const margin = Math.max(4, Math.round(h * 0.04));
  return corners.some((p) => p.y >= h - 1 - margin);
}

/** True when any corner sits near the left/right frame edge (hand-held fill risk). */
function nearFrameSide(corners: Point[], w: number) {
  const margin = Math.max(4, Math.round(w * 0.04));
  return corners.some((p) => p.x <= margin || p.x >= w - 1 - margin);
}

function dist(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function quadArea(quad: Quad) {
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
