// Detect the card in a raw frame, warp it to 63:88 only when clearly skewed, otherwise
// keep an axis-aligned margin crop of real photo pixels. Never letterbox with black fill.

import { assessQuad, detectCardQuad, grayFromRgba } from './detectCard';
import { CARD_ASPECT, FLAT_HEIGHT, FLAT_WIDTH, fullFrameQuad, orderQuad, quadToPixels, type Quad } from './geometry';
import { fittedSize } from './imageFile';
import { canvasToJpeg, warpQuadToCard } from './warp';

/** Minimum outward margin around the detected card (fraction of box size). */
export const CROP_MARGIN = 0.05;

export interface FlattenResult {
  /** Cropped JPEG (real photo pixels only — never black letterbox fill). */
  flat: Blob;
  /** Canvas of the processed crop for OCR bands (same pixels as `flat`). */
  canvas: HTMLCanvasElement;
  quad: Quad;
  confidence: number;
  method: 'mask' | 'full' | 'aabb' | 'manual' | 'original';
  /** True when perspective warp was applied. */
  warped: boolean;
}

export interface PixelCrop {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** True when the crop is the whole frame (edges uncertain / near-full). */
  fullFrame: boolean;
}

export async function loadBitmap(blob: Blob): Promise<ImageBitmap> {
  if (typeof createImageBitmap !== 'function') throw new Error('This browser cannot read that picture.');
  return createImageBitmap(blob);
}

/** Downscale a raw frame in memory (keeps aspect) for detection speed and retry. */
export async function prepareRawFrame(blob: Blob, maxEdge = 1600): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await loadBitmap(blob);
  try {
    const { width, height } = fittedSize(bitmap.width, bitmap.height, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot read that picture.');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const out = await canvasToJpeg(canvas, 0.9);
    return { blob: out, width, height };
  } finally {
    bitmap.close();
  }
}

export async function flattenCardPhoto(
  raw: Blob,
  opts?: { quad?: Quad; useOriginal?: boolean },
): Promise<FlattenResult> {
  const bitmap = await loadBitmap(raw);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('This browser cannot read that picture.');
    ctx.drawImage(bitmap, 0, 0);

    if (opts?.useOriginal) {
      const kept = scaleKeepAspect(canvas);
      const flat = await canvasToJpeg(kept, 0.85);
      return {
        flat,
        canvas: kept,
        quad: fullFrameQuad(),
        confidence: 0,
        method: 'original',
        warped: false,
      };
    }

    // Manual corner adjust — honor the user's quad, but still avoid wild stretch when nearly aligned.
    if (opts?.quad) {
      const pixel = quadToPixels(opts.quad, canvas.width, canvas.height);
      const quality = assessQuad(pixel, canvas.width, canvas.height);
      if (quality.warpWorthy && quality.skew >= 0.06) {
        const padded = expandNormQuad(opts.quad, CROP_MARGIN);
        const warped = warpQuadToCard(canvas, canvas.width, canvas.height, padded);
        const flat = await canvasToJpeg(warped.canvas, 0.85);
        return { flat, canvas: warped.canvas, quad: opts.quad, confidence: 1, method: 'manual', warped: true };
      }
      const cropped = axisAlignedMarginCrop(canvas, opts.quad);
      const flat = await canvasToJpeg(cropped, 0.85);
      return { flat, canvas: cropped, quad: opts.quad, confidence: 1, method: 'manual', warped: false };
    }

    // Auto-detect on a smaller gray buffer.
    const scale = Math.min(1, 480 / Math.max(canvas.width, canvas.height));
    const dw = Math.max(16, Math.round(canvas.width * scale));
    const dh = Math.max(16, Math.round(canvas.height * scale));
    const small = document.createElement('canvas');
    small.width = dw;
    small.height = dh;
    const sctx = small.getContext('2d', { willReadFrequently: true });
    if (!sctx) throw new Error('This browser cannot read that picture.');
    sctx.drawImage(canvas, 0, 0, dw, dh);
    const smallRgba = sctx.getImageData(0, 0, dw, dh);
    const detected = detectCardQuad(grayFromRgba(smallRgba.data, dw, dh));

    if (detected.skipCrop || detected.method === 'full') {
      const kept = scaleKeepAspect(canvas);
      const flat = await canvasToJpeg(kept, 0.85);
      return {
        flat,
        canvas: kept,
        quad: detected.quad,
        confidence: detected.confidence,
        method: 'full',
        warped: false,
      };
    }

    // Perspective warp only when the detector is very sure — never stretch a flat phone photo.
    if (detected.warpWorthy && detected.confidence >= 0.7 && detected.method === 'mask') {
      const padded = expandNormQuad(detected.quad, CROP_MARGIN);
      const warped = warpQuadToCard(canvas, canvas.width, canvas.height, padded);
      const safe = scaleKeepAspect(canvas);
      const warpedOk = warpedLooksLikeCard(warped.canvas);
      // Prefer the less destructive full-frame result when the warp clips heavily.
      if (!warpedOk || blackBorderRatio(warped.canvas) > 0.08) {
        const flat = await canvasToJpeg(safe, 0.85);
        return {
          flat,
          canvas: safe,
          quad: fullFrameQuad(),
          confidence: detected.confidence * 0.7,
          method: 'full',
          warped: false,
        };
      }
      const flat = await canvasToJpeg(warped.canvas, 0.85);
      return {
        flat,
        canvas: warped.canvas,
        quad: detected.quad,
        confidence: detected.confidence,
        method: 'mask',
        warped: true,
      };
    }

    const cropped = axisAlignedMarginCrop(canvas, detected.quad);
    const flat = await canvasToJpeg(cropped, 0.85);
    return {
      flat,
      canvas: cropped,
      quad: detected.quad,
      confidence: detected.confidence,
      method: detected.method === 'aabb' ? 'aabb' : 'mask',
      warped: false,
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Pure geometry for a margin-only crop. Padding expands outward from the detected
 * card; when it would leave the frame, shrink that side's padding (never invent fill).
 * Near-full / uncertain boxes return the full frame.
 */
export function computeMarginCrop(
  width: number,
  height: number,
  normQuad: Quad,
  margin = CROP_MARGIN,
): PixelCrop {
  const [tl, tr, br, bl] = normQuad;
  const minX = Math.min(tl.x, tr.x, br.x, bl.x) * width;
  const maxX = Math.max(tl.x, tr.x, br.x, bl.x) * width;
  const minY = Math.min(tl.y, tr.y, br.y, bl.y) * height;
  const maxY = Math.max(tl.y, tr.y, br.y, bl.y) * height;
  const boxW = Math.max(1, maxX - minX);
  const boxH = Math.max(1, maxY - minY);
  const pad = Math.max(margin, 0.04);
  const wantLeft = boxW * pad;
  const wantRight = boxW * pad;
  const wantTop = boxH * pad;
  const wantBottom = boxH * pad;

  // Shrink padding on sides that would run past the frame — never add fill pixels.
  const left = Math.min(wantLeft, minX);
  const top = Math.min(wantTop, minY);
  const right = Math.min(wantRight, width - maxX);
  const bottom = Math.min(wantBottom, height - maxY);

  const sx = Math.max(0, Math.floor(minX - left));
  const sy = Math.max(0, Math.floor(minY - top));
  const ex = Math.min(width, Math.ceil(maxX + right));
  const ey = Math.min(height, Math.ceil(maxY + bottom));
  const sw = Math.max(1, ex - sx);
  const sh = Math.max(1, ey - sy);
  const area = (sw * sh) / (width * height);
  const hugsEdge = sx <= 1 || sy <= 1 || ex >= width - 1 || ey >= height - 1;
  const nearFull = area >= 0.78;
  if (nearFull || (hugsEdge && area >= 0.65)) {
    return { sx: 0, sy: 0, sw: width, sh: height, fullFrame: true };
  }
  return { sx, sy, sw, sh, fullFrame: false };
}

/**
 * Assert helper for tests: given a known card rect in the source and the crop
 * that was taken, are all four card edges inside the crop with at least `minMargin`
 * fraction of the card size on each side (or shrunk only because of the frame)?
 */
export function cropContainsCardWithMargin(
  crop: PixelCrop,
  card: { x0: number; y0: number; x1: number; y1: number },
  frame: { width: number; height: number },
  minMargin = 0.04,
): { ok: boolean; left: number; right: number; top: number; bottom: number } {
  const cardW = Math.max(1, card.x1 - card.x0);
  const cardH = Math.max(1, card.y1 - card.y0);
  const left = (card.x0 - crop.sx) / cardW;
  const right = (crop.sx + crop.sw - card.x1) / cardW;
  const top = (card.y0 - crop.sy) / cardH;
  const bottom = (crop.sy + crop.sh - card.y1) / cardH;
  // Edge flush with the frame is allowed (padding shrunk); interior cuts are not.
  const leftOk = left >= minMargin - 1e-6 || crop.sx <= 0;
  const rightOk = right >= minMargin - 1e-6 || crop.sx + crop.sw >= frame.width;
  const topOk = top >= minMargin - 1e-6 || crop.sy <= 0;
  const bottomOk = bottom >= minMargin - 1e-6 || crop.sy + crop.sh >= frame.height;
  // Never cut inside the card.
  const inside =
    crop.sx <= card.x0 + 0.5 &&
    crop.sy <= card.y0 + 0.5 &&
    crop.sx + crop.sw >= card.x1 - 0.5 &&
    crop.sy + crop.sh >= card.y1 - 0.5;
  return { ok: inside && leftOk && rightOk && topOk && bottomOk, left, right, top, bottom };
}

/** Scale the source to fit within FLAT_* without letterbox fill — output keeps source aspect. */
function scaleKeepAspect(source: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = fittedSize(source.width, source.height, Math.max(FLAT_WIDTH, FLAT_HEIGHT));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

/**
 * Axis-aligned crop of the quad's bounding box with outward-only margin.
 * Uses only real surrounding photo pixels — never black letterbox fill.
 */
function axisAlignedMarginCrop(source: HTMLCanvasElement, normQuad: Quad): HTMLCanvasElement {
  const crop = computeMarginCrop(source.width, source.height, normQuad, CROP_MARGIN);
  if (crop.fullFrame) return scaleKeepAspect(source);

  const maxEdge = Math.max(FLAT_WIDTH, FLAT_HEIGHT);
  const { width, height } = fittedSize(crop.sw, crop.sh, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, width, height);
  return canvas;
}

/** Expand a normalized quad outward from its centroid (for warp margin). */
function expandNormQuad(quad: Quad, margin: number): Quad {
  const [tl, tr, br, bl] = orderQuad(quad);
  const cx = (tl.x + tr.x + br.x + bl.x) / 4;
  const cy = (tl.y + tr.y + br.y + bl.y) / 4;
  const expand = (p: { x: number; y: number }) => ({
    x: Math.max(0, Math.min(1, p.x + (p.x - cx) * margin * 2)),
    y: Math.max(0, Math.min(1, p.y + (p.y - cy) * margin * 2)),
  });
  return orderQuad([expand(tl), expand(tr), expand(br), expand(bl)]);
}

/** @deprecated Prefer scaleKeepAspect / rawFrameCanvas — kept for older call sites. */
export function letterboxOriginal(source: HTMLCanvasElement) {
  return { canvas: scaleKeepAspect(source) };
}

/**
 * Draw the raw photo onto a canvas without forcing 63:88. OCR of the bottom third
 * must use this — letterboxing a tall phone frame moves the number strip off the
 * card-relative bands.
 */
export async function rawFrameCanvas(raw: Blob, maxEdge = 1280): Promise<HTMLCanvasElement> {
  const bitmap = await loadBitmap(raw);
  try {
    const { width, height } = fittedSize(bitmap.width, bitmap.height, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return canvas;
    ctx.drawImage(bitmap, 0, 0, width, height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

function blackBorderRatio(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let dark = 0;
  const band = Math.max(2, Math.floor(Math.min(width, height) * 0.06));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= band && y >= band && x < width - band && y < height - band) continue;
      const i = (y * width + x) * 4;
      if (data[i] + data[i + 1] + data[i + 2] < 40) dark++;
    }
  }
  const borderPixels = width * height - Math.max(0, width - 2 * band) * Math.max(0, height - 2 * band);
  return borderPixels ? dark / borderPixels : 0;
}

/** Reject warps that empty the frame or leave a non-card aspect content box. */
function warpedLooksLikeCard(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let bright = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] + data[i + 1] + data[i + 2] < 48) continue;
      bright++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (bright / (width * height) < 0.35) return false;
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const ratio = bw / bh / CARD_ASPECT;
  return ratio >= 0.82 && ratio <= 1.22;
}
