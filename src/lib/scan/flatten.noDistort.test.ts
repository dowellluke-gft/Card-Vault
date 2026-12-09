import { describe, expect, it } from 'vitest';
import { assessQuad, detectCardQuad } from './detectCard';
import { CARD_ASPECT } from './geometry';

/**
 * Distortion must be impossible by default: flat / near-full-frame photos never
 * get a perspective warp. Only a clearly skewed, card-aspect, non-full quad may.
 */
describe('no default distortion', () => {
  it('does not mark a flat card-aspect fill as warpWorthy', () => {
    const w = 126;
    const h = 176;
    expect(w / h).toBeCloseTo(CARD_ASPECT, 5);
    const data = new Uint8ClampedArray(w * h);
    data.fill(30);
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) data[y * w + x] = 200;
    }
    // Finger on the left edge — must not invent a warp.
    for (let y = 50; y < 100; y++) data[y * w + 1] = 220;

    const result = detectCardQuad({ width: w, height: h, data });
    expect(result.warpWorthy).toBe(false);
  });

  it('rejects nearly-full quads even when slightly skewed', () => {
    const w = 200;
    const h = 280;
    // Trapezoid covering ~90% of the frame — looks like a bad full-frame warp.
    const corners = [
      { x: 8, y: 10 },
      { x: 190, y: 14 },
      { x: 196, y: 270 },
      { x: 6, y: 268 },
    ];
    const quality = assessQuad(corners, w, h, 0.9);
    expect(quality.warpWorthy).toBe(false);
  });

  it('allows warp only for a clear inset perspective card quad', () => {
    const w = 200;
    const h = 280;
    // Strong trapezoid inset from the edges (~card-sized, clear skew).
    const corners = [
      { x: 45, y: 35 },
      { x: 145, y: 55 },
      { x: 160, y: 235 },
      { x: 35, y: 215 },
    ];
    const quality = assessQuad(corners, w, h, 0.35);
    expect(quality.ok).toBe(true);
    expect(quality.warpWorthy).toBe(true);
  });
});
