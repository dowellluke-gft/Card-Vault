// Perspective-correct a photo onto a straight 63:88 card canvas.

import { applyHomography, FLAT_HEIGHT, FLAT_WIDTH, perspectiveFromUnitSquare, quadToPixels, type Quad } from './geometry';

export interface WarpResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

/** Sample the source so the unit square of the flat card lands on the detected quad. */
export function warpQuadToCard(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  normQuad: Quad,
  outWidth = FLAT_WIDTH,
  outHeight = FLAT_HEIGHT,
): WarpResult {
  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { canvas, width: outWidth, height: outHeight };

  const src = document.createElement('canvas');
  src.width = sourceWidth;
  src.height = sourceHeight;
  const sctx = src.getContext('2d', { willReadFrequently: true });
  if (!sctx) {
    ctx.drawImage(source, 0, 0, outWidth, outHeight);
    return { canvas, width: outWidth, height: outHeight };
  }
  sctx.drawImage(source, 0, 0);
  const srcData = sctx.getImageData(0, 0, sourceWidth, sourceHeight).data;

  const pixelQuad = quadToPixels(normQuad, sourceWidth, sourceHeight);
  const forward = perspectiveFromUnitSquare(pixelQuad);
  const out = ctx.createImageData(outWidth, outHeight);
  const dst = out.data;

  for (let y = 0; y < outHeight; y++) {
    const v = (y + 0.5) / outHeight;
    for (let x = 0; x < outWidth; x++) {
      const u = (x + 0.5) / outWidth;
      const sample = applyHomography(forward, u, v);
      const o = (y * outWidth + x) * 4;
      // Clamp to the source edge instead of painting black letterbox fill.
      const sx = Math.max(0, Math.min(sourceWidth - 1.001, sample.x));
      const sy = Math.max(0, Math.min(sourceHeight - 1.001, sample.y));
      const x0 = sx | 0;
      const y0 = sy | 0;
      const x1 = Math.min(sourceWidth - 1, x0 + 1);
      const y1 = Math.min(sourceHeight - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sourceWidth + x0) * 4;
      const i10 = (y0 * sourceWidth + x1) * 4;
      const i01 = (y1 * sourceWidth + x0) * 4;
      const i11 = (y1 * sourceWidth + x1) * 4;
      for (let c = 0; c < 3; c++) {
        const v00 = srcData[i00 + c];
        const v10 = srcData[i10 + c];
        const v01 = srcData[i01 + c];
        const v11 = srcData[i11 + c];
        dst[o + c] = (v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy) | 0;
      }
      dst[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return { canvas, width: outWidth, height: outHeight };
}

export async function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.85): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality));
  if (!blob) throw new Error('Could not encode the flattened card.');
  return blob;
}
