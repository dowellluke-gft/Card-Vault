// Where the printed collector number and the card name sit on a flattened 63:88 card.

export interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Bottom-left collector number only (e.g. 052/128). Kept narrow so the 30th
 * Celebration NN/30 stamp to the right of the number cannot dominate OCR.
 */
export const NUMBER_CROP: NormRect = { x: 0.02, y: 0.86, w: 0.4, h: 0.12 };
/** Slightly taller bottom-left band when the tight crop misses the fraction. */
export const NUMBER_CROP_WIDE: NormRect = { x: 0.01, y: 0.82, w: 0.5, h: 0.16 };
/** Bottom-right band — older and some modern layouts put the number there. */
export const NUMBER_CROP_RIGHT: NormRect = { x: 0.45, y: 0.86, w: 0.53, h: 0.12 };
/**
 * Generous bottom third of an uncropped / letterboxed original photo.
 * Used when the processed crop may have shaved the number strip.
 */
export const ORIGINAL_BOTTOM_STRIP: NormRect = { x: 0.02, y: 0.62, w: 0.96, h: 0.36 };
/** Bottom-left half of that generous strip (collector number + set code). */
export const ORIGINAL_BOTTOM_LEFT: NormRect = { x: 0.02, y: 0.68, w: 0.55, h: 0.3 };
/**
 * Name band: top-left, below BASIC/STAGE, left of HP.
 * Tall enough that a slightly short crop still keeps the name.
 */
export const NAME_CROP: NormRect = { x: 0.04, y: 0.04, w: 0.52, h: 0.11 };
/** Top band of an original phone photo — name often still readable here. */
export const ORIGINAL_NAME_BAND: NormRect = { x: 0.05, y: 0.02, w: 0.7, h: 0.22 };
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
