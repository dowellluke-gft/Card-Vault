import { describe, expect, it } from 'vitest';
import { variantCueScore, type PrintCues } from './printCues';

const base: PrintCues = {
  reverseLikely: false,
  holoLikely: false,
  jumboLikely: false,
  artSparkle: 0.1,
  borderFoil: 0.05,
};

describe('variantCueScore', () => {
  it('boosts reverse holo when the border looks foiled', () => {
    const cues = { ...base, reverseLikely: true, borderFoil: 0.4 };
    expect(variantCueScore('reverse', 'Reverse Holo', cues, false)).toBeGreaterThan(
      variantCueScore('normal', 'Normal', cues, false),
    );
  });

  it('boosts holo when the art looks sparkly', () => {
    const cues = { ...base, holoLikely: true, artSparkle: 0.45 };
    expect(variantCueScore('holo', 'Holo', cues, false)).toBeGreaterThan(variantCueScore('normal', 'Normal', cues, false));
  });

  it('boosts promo printings for promo OCR', () => {
    expect(variantCueScore('holo.stamp', 'Holo · Staff Stamp', base, true)).toBeGreaterThan(
      variantCueScore('normal', 'Normal', base, true),
    );
  });

  it('boosts jumbo when the photo aspect is oversize', () => {
    const cues = { ...base, jumboLikely: true };
    expect(variantCueScore('holo.jumbo', 'Holo · Jumbo', cues, false)).toBeGreaterThan(
      variantCueScore('holo', 'Holo', cues, false),
    );
  });
});
