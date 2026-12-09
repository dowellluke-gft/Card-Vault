import { describe, expect, it } from 'vitest';
import { detectCardQuad } from './detectCard';
import { CARD_ASPECT } from './geometry';

/**
 * Regression: flat photos that already fill a near-63:88 frame must not get a
 * destructive perspective warp (owner Fennekin case — finger on the edge).
 */
describe('flat photo geometry', () => {
  it('marks a filled card-aspect frame as skipCrop / not warpWorthy', () => {
    const w = 126;
    const h = 176; // exactly 63:88 * 2
    expect(w / h).toBeCloseTo(CARD_ASPECT, 5);
    const data = new Uint8ClampedArray(w * h);
    data.fill(40);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) data[y * w + x] = 210;
    }
    // Left-edge finger
    for (let y = 40; y < 90; y++) data[y * w + 0] = 230;

    const result = detectCardQuad({ width: w, height: h, data });
    expect(result.warpWorthy).toBe(false);
    expect(result.skipCrop || result.method === 'full' || result.method === 'aabb').toBe(true);
    // Full-frame / AABB quads stay axis-aligned (no diamond warp corners).
    const [tl, tr, br, bl] = result.quad;
    expect(Math.abs(tl.y - tr.y)).toBeLessThan(0.05);
    expect(Math.abs(bl.y - br.y)).toBeLessThan(0.05);
    expect(Math.abs(tl.x - bl.x)).toBeLessThan(0.05);
    expect(Math.abs(tr.x - br.x)).toBeLessThan(0.05);
    void CARD_ASPECT;
  });
});
