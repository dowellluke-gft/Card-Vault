// Where the printed collector number and the card name sit on a flattened 63:88 card.

export interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bottom-left collector number, e.g. 011/086. */
export const NUMBER_CROP: NormRect = { x: 0, y: 0.82, w: 0.58, h: 0.16 };
/** Wider bottom-left band when the tight crop misses the fraction. */
export const NUMBER_CROP_WIDE: NormRect = { x: 0, y: 0.72, w: 0.72, h: 0.26 };
/** Bottom-right band — older and some modern layouts put the number there. */
export const NUMBER_CROP_RIGHT: NormRect = { x: 0.42, y: 0.82, w: 0.56, h: 0.16 };
/** Name bar under the top border. */
export const NAME_CROP: NormRect = { x: 0.04, y: 0.035, w: 0.72, h: 0.12 };
/** Artwork window used for a light perceptual hash. */
export const ART_CROP: NormRect = { x: 0.08, y: 0.16, w: 0.84, h: 0.42 };
/**
 * Tiny set-symbol icon at bottom-left, left of the collector number / set code.
 * Matched against TCGdex set `symbol` assets via perceptual hash.
 */
export const SET_SYMBOL_CROP: NormRect = { x: 0.015, y: 0.875, w: 0.12, h: 0.1 };
/** Card border strip — reverse holos glitter here more than plain prints. */
export const BORDER_CROP: NormRect = { x: 0.02, y: 0.04, w: 0.96, h: 0.06 };

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Map a normalized crop onto a photo. Always stays inside the image. */
export function cropPixels(width: number, height: number, rect: NormRect): PixelRect {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const x = clamp(Math.round(rect.x * safeW), 0, safeW - 1);
  const y = clamp(Math.round(rect.y * safeH), 0, safeH - 1);
  const w = clamp(Math.round(rect.w * safeW), 1, safeW - x);
  const h = clamp(Math.round(rect.h * safeH), 1, safeH - y);
  return { x, y, w, h };
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}
