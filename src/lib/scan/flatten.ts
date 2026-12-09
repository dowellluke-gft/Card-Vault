// Detect the card in a raw frame, warp it to 63:88 only when clearly skewed, otherwise
// keep an axis-aligned / letterboxed crop. Prefer the less destructive result.

import { assessQuad, detectCardQuad, grayFromRgba } from './detectCard';
import { CARD_ASPECT, FLAT_HEIGHT, FLAT_WIDTH, fullFrameQuad, quadToPixels, type Quad } from './geometry';
import { fittedSize } from './imageFile';
import { canvasToJpeg, warpQuadToCard } from './warp';

export interface FlattenResult {
  /** Perspective-corrected card JPEG (or the letterboxed original when using raw). */
  flat: Blob;
  /** Canvas of the flattened card for OCR bands. */
  canvas: HTMLCanvasElement;
  quad: Quad;
  confidence: number;
  method: 'mask' | 'full' | 'aabb' | 'manual' | 'original';
  /** True when perspective warp was applied. */
  warped: boolean;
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
      const letterbox = letterboxToCard(canvas);
      const flat = await canvasToJpeg(letterbox.canvas, 0.85);
      return {
        flat,
        canvas: letterbox.canvas,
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
        const warped = warpQuadToCard(canvas, canvas.width, canvas.height, opts.quad);
        const flat = await canvasToJpeg(warped.canvas, 0.85);
        return { flat, canvas: warped.canvas, quad: opts.quad, confidence: 1, method: 'manual', warped: true };
      }
      const cropped = axisAlignedContain(canvas, opts.quad);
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
      const letterbox = letterboxToCard(canvas);
      const flat = await canvasToJpeg(letterbox.canvas, 0.85);
      return {
        flat,
        canvas: letterbox.canvas,
        quad: detected.quad,
        confidence: detected.confidence,
        method: 'full',
        warped: false,
      };
    }

    // Default: axis-aligned contain crop (no stretch). Perspective warp only when the
    // detector is very sure — never stretch a flat / near-full-frame phone photo.
    if (detected.warpWorthy && detected.confidence >= 0.7 && detected.method === 'mask') {
      const warped = warpQuadToCard(canvas, canvas.width, canvas.height, detected.quad);
      const safe = letterboxToCard(canvas);
      const warpedOk = warpedLooksLikeCard(warped.canvas);
      // Prefer the less destructive result when the warp clips heavily or aspect drifts.
      if (
        !warpedOk ||
        (blackBorderRatio(warped.canvas) > 0.12 && blackBorderRatio(safe.canvas) < blackBorderRatio(warped.canvas))
      ) {
        const flat = await canvasToJpeg(safe.canvas, 0.85);
        return {
          flat,
          canvas: safe.canvas,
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

    const cropped = axisAlignedContain(canvas, detected.quad);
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

/** Pad/crop the full frame into 63:88 without perspective (Use original / skip crop). */
function letterboxToCard(source: HTMLCanvasElement) {
  void CARD_ASPECT;
  const canvas = document.createElement('canvas');
  canvas.width = FLAT_WIDTH;
  canvas.height = FLAT_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas };
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, FLAT_WIDTH, FLAT_HEIGHT);
  const scale = Math.min(FLAT_WIDTH / source.width, FLAT_HEIGHT / source.height);
  const w = source.width * scale;
  const h = source.height * scale;
  ctx.drawImage(source, (FLAT_WIDTH - w) / 2, (FLAT_HEIGHT - h) / 2, w, h);
  return { canvas };
}

/**
 * Axis-aligned crop of the quad's bounding box, then contain into 63:88 without stretching.
 * Padding only ever expands outward — never trim into the detected card edges. Extra vertical
 * pad protects the name band and the bottom number strip. When the padded box covers most of
 * the frame (or hugs the bottom), letterbox the whole original instead.
 */
function axisAlignedContain(source: HTMLCanvasElement, normQuad: Quad): HTMLCanvasElement {
  const [tl, tr, br, bl] = normQuad;
  const minX = Math.min(tl.x, tr.x, br.x, bl.x) * source.width;
  const maxX = Math.max(tl.x, tr.x, br.x, bl.x) * source.width;
  const minY = Math.min(tl.y, tr.y, br.y, bl.y) * source.height;
  const maxY = Math.max(tl.y, tr.y, br.y, bl.y) * source.height;
  const boxW = Math.max(1, maxX - minX);
  const boxH = Math.max(1, maxY - minY);
  const padX = boxW * 0.06;
  const padTop = boxH * 0.08;
  const padBottom = boxH * 0.14;
  const sx = Math.max(0, Math.floor(minX - padX));
  const sy = Math.max(0, Math.floor(minY - padTop));
  const ex = Math.min(source.width, Math.ceil(maxX + padX));
  const ey = Math.min(source.height, Math.ceil(maxY + padBottom));
  const sw = Math.max(1, ex - sx);
  const sh = Math.max(1, ey - sy);

  // Unsure / nearly full / bottom strip at frame edge → keep the whole original photo.
  const area = (sw * sh) / (source.width * source.height);
  const hugsBottom = ey >= source.height - 2 || maxY >= source.height * 0.96;
  if (area >= 0.78 || hugsBottom) {
    return letterboxToCard(source).canvas;
  }

  const canvas = document.createElement('canvas');
  canvas.width = FLAT_WIDTH;
  canvas.height = FLAT_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, FLAT_WIDTH, FLAT_HEIGHT);
  const scale = Math.min(FLAT_WIDTH / sw, FLAT_HEIGHT / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(source, sx, sy, sw, sh, (FLAT_WIDTH - dw) / 2, (FLAT_HEIGHT - dh) / 2, dw, dh);
  return canvas;
}

/** Expose letterbox for OCR of the original frame (bottom-third / name-band reads). */
export function letterboxOriginal(source: HTMLCanvasElement) {
  return letterboxToCard(source);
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
