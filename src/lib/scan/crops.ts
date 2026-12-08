// Where the printed collector number and the card name sit on a standard Pokémon card.
// Fractions of the full photo so a tilted snap still mostly lands in the crop.

export interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bottom-left collector number, e.g. 011/086. */
export const NUMBER_CROP: NormRect = { x: 0, y: 0.8, w: 0.62, h: 0.18 };
/** Wider bottom band used when the tight crop misses the fraction. */
export const NUMBER_CROP_WIDE: NormRect = { x: 0, y: 0.7, w: 0.8, h: 0.3 };
/** Name bar under the top border. */
export const NAME_CROP: NormRect = { x: 0.04, y: 0.03, w: 0.78, h: 0.14 };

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
