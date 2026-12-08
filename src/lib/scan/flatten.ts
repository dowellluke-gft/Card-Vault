// Detect the card in a raw frame, warp it to 63:88, and return a JPEG for OCR + storage.

import { detectCardQuad, grayFromRgba } from './detectCard';
import { CARD_ASPECT, FLAT_HEIGHT, FLAT_WIDTH, fullFrameQuad, type Quad } from './geometry';
import { fittedSize } from './imageFile';
import { canvasToJpeg, warpQuadToCard } from './warp';

export interface FlattenResult {
  /** Perspective-corrected card JPEG (or the letterboxed original when using raw). */
  flat: Blob;
  /** Canvas of the flattened card for OCR bands. */
  canvas: HTMLCanvasElement;
  quad: Quad;
  confidence: number;
  method: 'mask' | 'full' | 'manual' | 'original';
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
      };
    }

    let quad = opts?.quad;
    let confidence = 1;
    let method: FlattenResult['method'] = 'manual';
    if (!quad) {
      // Detect on a smaller gray buffer.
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
      quad = detected.quad;
      confidence = detected.confidence;
      method = detected.method;
    }

    const warped = warpQuadToCard(canvas, canvas.width, canvas.height, quad);
    const flat = await canvasToJpeg(warped.canvas, 0.85);
    return { flat, canvas: warped.canvas, quad, confidence, method };
  } finally {
    bitmap.close();
  }
}

/** Pad/crop the full frame into 63:88 without perspective (Use original). */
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
