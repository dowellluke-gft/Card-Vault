import { describe, expect, it } from 'vitest';
import { averageHashFromImageData, hammingHex, histDistance, colorHistogram } from './artHash';

describe('artHash', () => {
  it('hashes similar images closer than unrelated ones', () => {
    const a = patterned(64, 64, 'red');
    const b = patterned(64, 64, 'red-soft');
    const c = patterned(64, 64, 'blue');
    const ha = averageHashFromImageData(a, 64, 64);
    const hb = averageHashFromImageData(b, 64, 64);
    const hc = averageHashFromImageData(c, 64, 64);
    expect(hammingHex(ha, hb)).toBeLessThan(hammingHex(ha, hc));
    expect(histDistance(colorHistogram(a), colorHistogram(b))).toBeLessThan(histDistance(colorHistogram(a), colorHistogram(c)));
  });
});

function patterned(w: number, h: number, kind: 'red' | 'red-soft' | 'blue') {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const stripe = ((x / 8) | 0) % 2 === ((y / 8) | 0) % 2;
      if (kind === 'blue') {
        data[i] = stripe ? 30 : 60;
        data[i + 1] = stripe ? 40 : 80;
        data[i + 2] = stripe ? 220 : 160;
      } else if (kind === 'red-soft') {
        data[i] = stripe ? 210 : 150;
        data[i + 1] = stripe ? 50 : 70;
        data[i + 2] = stripe ? 45 : 55;
      } else {
        data[i] = stripe ? 220 : 160;
        data[i + 1] = stripe ? 40 : 60;
        data[i + 2] = stripe ? 40 : 50;
      }
      data[i + 3] = 255;
    }
  }
  return data;
}
