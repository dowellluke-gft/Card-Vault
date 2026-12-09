// Regression: number strip near the frame bottom must stay inside the crop.
// Owner iPhone cases (Pikachu 052/128, Weedle) lost the bottom band when AABB
// hugged a bright art blob and shaved the darker collector-number strip.
import { describe, expect, it } from 'vitest';
import { CARD_ASPECT } from './geometry';
import { detectCardQuad } from './detectCard';
import { NAME_CROP, NUMBER_CROP, ORIGINAL_BOTTOM_STRIP, cropPixels } from './crops';
import { preferredVariant, rankMatches, type MatchCard } from './match';
import { variantCueScore, type PrintCues } from './printCues';
import { mergeParsedReads, parseCardOcr } from './parseOcr';

function phoneCardScene(opts: {
  sideMargin: number;
  bottomMargin: number;
  darkBottomStrip?: boolean;
}) {
  const W = 390;
  const H = 844;
  const data = new Uint8ClampedArray(W * H);
  data.fill(28);
  const cardW = W - opts.sideMargin * 2;
  const cardH = Math.round(cardW / CARD_ASPECT);
  const x0 = opts.sideMargin;
  const y0 = H - cardH - opts.bottomMargin;
  const x1 = x0 + cardW;
  const y1 = y0 + cardH;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) data[y * W + x] = 205;
  }
  const artY0 = y0 + Math.round(cardH * 0.14);
  const artY1 = y0 + Math.round(cardH * 0.55);
  for (let y = artY0; y < artY1; y++) {
    for (let x = x0 + 8; x < x1 - 8; x++) data[y * W + x] = 240;
  }
  if (opts.darkBottomStrip !== false) {
    const botY0 = y0 + Math.round(cardH * 0.885);
    for (let y = botY0; y < y1; y++) {
      for (let x = x0; x < x1; x++) data[y * W + x] = 150;
    }
    for (let y = botY0 + 3; y < Math.min(y1 - 1, botY0 + 18); y++) {
      for (let x = x0 + 6; x < x0 + Math.round(cardW * 0.35); x++) data[y * W + x] = 35;
    }
  }
  return { width: W, height: H, data, card: { x0, y0, x1, y1 } };
}

function quadBox(quad: { x: number; y: number }[], w: number, h: number) {
  const xs = quad.map((p) => p.x * (w - 1));
  const ys = quad.map((p) => p.y * (h - 1));
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

describe('bottom strip coverage', () => {
  it('keeps the number strip when the card fills the phone frame', () => {
    const scene = phoneCardScene({ sideMargin: 6, bottomMargin: 28 });
    const result = detectCardQuad(scene);
    const box = quadBox(result.quad, scene.width, scene.height);
    const keeps =
      result.skipCrop ||
      result.method === 'full' ||
      box.maxY >= scene.card.y1 - 3;
    expect(keeps).toBe(true);
    expect(box.minY).toBeLessThanOrEqual(scene.card.y0 + 6);
  });

  it('keeps the number strip when it sits near the frame bottom edge', () => {
    const scene = phoneCardScene({ sideMargin: 18, bottomMargin: 6 });
    const result = detectCardQuad(scene);
    const box = quadBox(result.quad, scene.width, scene.height);
    const keeps =
      result.skipCrop ||
      result.method === 'full' ||
      box.maxY >= scene.card.y1 - 2;
    expect(keeps).toBe(true);
  });

  it('exposes generous original-frame bottom OCR bands', () => {
    expect(ORIGINAL_BOTTOM_STRIP.y).toBeLessThan(0.7);
    expect(ORIGINAL_BOTTOM_STRIP.y + ORIGINAL_BOTTOM_STRIP.h).toBeGreaterThan(0.95);
    expect(NUMBER_CROP.y + NUMBER_CROP.h).toBeGreaterThan(0.95);
    const bottom = cropPixels(1000, 1600, ORIGINAL_BOTTOM_STRIP);
    expect(bottom.y).toBeLessThan(1100);
    expect(bottom.y + bottom.h).toBeGreaterThan(1500);
    const name = cropPixels(630, 880, NAME_CROP);
    expect(name.y).toBeLessThan(80);
  });
});

describe('Weedle name-first ranking', () => {
  const cards: MatchCard[] = [
    {
      setId: 'sv6.5',
      setName: 'Shrouded Fable',
      official: 86,
      total: 99,
      cardId: 'weedle-sf',
      localId: '001',
      name: 'Weedle',
      image: 'https://example.com/weedle.png',
    },
    {
      setId: 'other86a',
      setName: 'Other A',
      official: 86,
      total: 99,
      cardId: 'snivy-a',
      localId: '001',
      name: 'Snivy',
    },
    {
      setId: 'other86b',
      setName: 'Other B',
      official: 86,
      total: 99,
      cardId: 'sewaddle-b',
      localId: '001',
      name: 'Sewaddle',
    },
    {
      setId: 'sv8',
      setName: 'Surging Sparks',
      official: 191,
      total: 252,
      cardId: 'weedle-other',
      localId: '001',
      name: 'Weedle',
    },
  ];

  it('ranks Weedle above other #001/086 Pokémon when the name is known', () => {
    const { matches, confidence } = rankMatches(
      {
        number: 1,
        prefix: '',
        total: 86,
        name: 'Weedle',
        setCode: '',
        regulationMark: '',
        isPromo: false,
        collectionIndex: null,
        hasHardFraction: true,
        rawNumber: '001/086',
        rawName: 'Weedle',
      },
      cards,
    );
    expect(matches[0].card.name).toBe('Weedle');
    expect(matches.some((m) => m.card.name === 'Snivy')).toBe(false);
    expect(confidence).not.toBe('low');
  });

  it('does not let unrelated #001 cards outrank Weedle when the name is clear', () => {
    const { matches } = rankMatches(
      {
        number: 1,
        prefix: '',
        total: 86,
        name: 'Weedle',
        setCode: '',
        regulationMark: '',
        isPromo: false,
        collectionIndex: null,
        hasHardFraction: true,
        rawNumber: '001/086',
        rawName: 'Weedle',
      },
      cards,
    );
    expect(matches[0].card.name).toBe('Weedle');
    expect(matches.filter((m) => m.card.name !== 'Weedle')).toHaveLength(0);
  });
});

describe('Pikachu 052/128 dual-read preference', () => {
  it('prefers 052/128 over a 30/30 celebration stamp when merging OCR', () => {
    const stamp = parseCardOcr({ numberText: '30/30', nameText: 'Pikachu' });
    const hard = parseCardOcr({ numberText: '052/128', nameText: 'Pikachu' });
    const merged = mergeParsedReads(stamp, hard);
    expect(merged.number).toBe(52);
    expect(merged.total).toBe(128);
    expect(merged.collectionIndex).toBe(30);
    expect(merged.name).toBe('Pikachu');
  });
});

describe('printing cue ranking', () => {
  it('prefers Normal when foil cues are ambiguous (flat Weedle photo)', () => {
    const flat: PrintCues = {
      reverseLikely: false,
      holoLikely: false,
      jumboLikely: false,
      artSparkle: 0.1,
      borderFoil: 0.08,
    };
    const normal = variantCueScore('normal', 'Normal', flat, false);
    const reverse = variantCueScore('reverse', 'Reverse Holo', flat, false);
    expect(normal).toBeGreaterThan(reverse);
    expect(
      preferredVariant([
        { variantKey: 'reverse' },
        { variantKey: 'normal' },
        { variantKey: 'holo' },
      ])?.variantKey,
    ).toBe('normal');
  });
});
