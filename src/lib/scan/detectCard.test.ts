import { describe, expect, it } from 'vitest';
import { detectCardQuad } from './detectCard';

describe('detectCardQuad', () => {
  it('finds a bright card on a dark background', () => {
    const w = 100;
    const h = 140;
    const data = new Uint8ClampedArray(w * h);
    // dark border
    data.fill(20);
    // bright card inset
    for (let y = 20; y < 120; y++) {
      for (let x = 15; x < 85; x++) data[y * w + x] = 200;
    }
    const result = detectCardQuad({ width: w, height: h, data });
    expect(result.method).toBe('mask');
    expect(result.quad[0].x).toBeGreaterThan(0.05);
    expect(result.quad[0].x).toBeLessThan(0.3);
    expect(result.quad[2].x).toBeGreaterThan(0.7);
  });

  it('falls back to the full frame when the card fills the photo', () => {
    const w = 80;
    const h = 80;
    const data = new Uint8ClampedArray(w * h);
    data.fill(180);
    const result = detectCardQuad({ width: w, height: h, data });
    expect(result.method).toBe('full');
    expect(result.quad[0]).toEqual({ x: 0, y: 0 });
    expect(result.quad[2]).toEqual({ x: 1, y: 1 });
  });
});
