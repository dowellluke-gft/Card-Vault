// Synthetic crop coverage: a known card rectangle must stay inside the detected
// quad (with margin). Prefers a slightly loose crop over clipping the border.
import { describe, expect, it } from 'vitest';
import { detectCardQuad } from './detectCard';

describe('crop coverage (synthetic)', () => {
  it('keeps the full card inside the detected quad with a small outer margin', () => {
    const w = 200;
    const h = 280;
    const card = { x0: 40, y0: 35, x1: 160, y1: 245 }; // ~63:88-ish on this canvas
    const data = new Uint8ClampedArray(w * h);
    data.fill(18);
    for (let y = card.y0; y < card.y1; y++) {
      for (let x = card.x0; x < card.x1; x++) data[y * w + x] = 200;
    }

    const result = detectCardQuad({ width: w, height: h, data });
    expect(result.method).toBe('mask');

    const xs = result.quad.map((p) => p.x * (w - 1));
    const ys = result.quad.map((p) => p.y * (h - 1));
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    // Must not clip the card body — prefer loose over tight.
    expect(minX).toBeLessThanOrEqual(card.x0 + 1);
    expect(minY).toBeLessThanOrEqual(card.y0 + 1);
    expect(maxX).toBeGreaterThanOrEqual(card.x1 - 1);
    expect(maxY).toBeGreaterThanOrEqual(card.y1 - 1);

    // Still roughly card-sized (not the whole frame).
    const area = ((maxX - minX) * (maxY - minY)) / (w * h);
    expect(area).toBeGreaterThan(0.2);
    expect(area).toBeLessThan(0.85);
  });

  it('survives a bright glare blob on the art without chopping the name band', () => {
    const w = 220;
    const h = 300;
    const card = { x0: 45, y0: 40, x1: 175, y1: 260 };
    const data = new Uint8ClampedArray(w * h);
    data.fill(12);
    for (let y = card.y0; y < card.y1; y++) {
      for (let x = card.x0; x < card.x1; x++) data[y * w + x] = 190;
    }
    // Holo glare mid-art
    for (let y = 110; y < 190; y++) {
      for (let x = 100; x < 150; x++) data[y * w + x] = 255;
    }

    const result = detectCardQuad({ width: w, height: h, data });
    const ys = result.quad.map((p) => p.y * (h - 1));
    const minY = Math.min(...ys);
    // Name/HP band sits at the top of the card — must not be cut off.
    expect(minY).toBeLessThanOrEqual(card.y0 + 4);
  });
});
