import { describe, expect, it } from 'vitest';
import { detectCardQuad, isPlausibleCardQuad } from './detectCard';

describe('detectCardQuad', () => {
  it('finds a bright card on a dark background with a loose outer margin', () => {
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
    expect(['mask', 'aabb']).toContain(result.method);
    expect(result.skipCrop).toBe(false);
    // Outset / AABB keeps the top-left outside the bright body so the name/HP band is not clipped.
    expect(result.quad[0].x).toBeLessThan(15 / (w - 1) + 0.08);
    expect(result.quad[0].y).toBeLessThan(20 / (h - 1) + 0.08);
    expect(result.quad[2].x).toBeGreaterThan(0.7);
    expect(result.quad[0].x).toBeGreaterThanOrEqual(0);
    expect(result.quad[0].y).toBeGreaterThanOrEqual(0);
  });

  it('falls back to a padded AABB when extreme corners are wildly skewed', () => {
    const w = 120;
    const h = 160;
    const data = new Uint8ClampedArray(w * h);
    data.fill(15);
    // Mostly-rectangular card
    for (let y = 30; y < 130; y++) {
      for (let x = 25; x < 95; x++) data[y * w + x] = 210;
    }
    // Glare spike that would pull one extreme corner inward if trusted alone
    for (let y = 32; y < 50; y++) {
      for (let x = 40; x < 55; x++) data[y * w + x] = 255;
    }
    const result = detectCardQuad({ width: w, height: h, data });
    expect(result.method).toBe('mask');
    // Keep the full card: top edge should stay near or above the real card top (with pad).
    expect(result.quad[0].y).toBeLessThanOrEqual(30 / (h - 1) + 0.05);
    expect(result.quad[2].y - result.quad[0].y).toBeGreaterThan(0.45);
  });

  it('falls back to the full frame when the card fills the photo', () => {
    const w = 80;
    const h = 80;
    const data = new Uint8ClampedArray(w * h);
    data.fill(180);
    const result = detectCardQuad({ width: w, height: h, data });
    expect(result.method).toBe('full');
    expect(result.warpWorthy).toBe(false);
    // Square fill is not card-aspect, but must still refuse to invent a warp.
    expect(result.quad[0]).toEqual({ x: 0, y: 0 });
    expect(result.quad[2]).toEqual({ x: 1, y: 1 });
  });

  it('skips inventing a warp on a flat near-card-aspect fill (finger-safe)', () => {
    const w = 63;
    const h = 88;
    const data = new Uint8ClampedArray(w * h);
    data.fill(30);
    // Card fills almost the entire frame
    for (let y = 2; y < 86; y++) {
      for (let x = 2; x < 61; x++) data[y * w + x] = 200;
    }
    // Finger-like bright blob on the left edge
    for (let y = 20; y < 50; y++) {
      for (let x = 0; x < 3; x++) data[y * w + x] = 220;
    }
    const result = detectCardQuad({ width: w, height: h, data });
    expect(result.warpWorthy).toBe(false);
    expect(result.method === 'full' || result.method === 'aabb').toBe(true);
  });

  it('rejects a collapsed quad as implausible', () => {
    expect(
      isPlausibleCardQuad(
        [
          { x: 10, y: 10 },
          { x: 90, y: 10 },
          { x: 90, y: 12 },
          { x: 10, y: 12 },
        ],
        100,
        140,
      ),
    ).toBe(false);
    expect(
      isPlausibleCardQuad(
        [
          { x: 20, y: 10 },
          { x: 80, y: 10 },
          { x: 80, y: 95 },
          { x: 20, y: 95 },
        ],
        100,
        140,
      ),
    ).toBe(true);
  });
});
