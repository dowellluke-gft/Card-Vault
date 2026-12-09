// Margin-safe crop: never cut inside the detected card; pad with real frame pixels
// only; when uncertain / near-full, keep the whole original. Includes a hand-held
// Jirachi-like fill case and tilted / finger-over-edge compositions.
import { describe, expect, it } from 'vitest';
import { detectCardQuad } from './detectCard';
import { CARD_ASPECT, fullFrameQuad } from './geometry';
import { computeMarginCrop, cropContainsCardWithMargin, CROP_MARGIN } from './flatten';
import { rankMatches, type MatchCard } from './match';

function paintCard(
  w: number,
  h: number,
  card: { x0: number; y0: number; x1: number; y1: number },
  opts?: { fingers?: boolean; tiltBright?: boolean },
) {
  const data = new Uint8ClampedArray(w * h);
  data.fill(32);
  for (let y = card.y0; y < card.y1; y++) {
    for (let x = card.x0; x < card.x1; x++) data[y * w + x] = 200;
  }
  // Bright art window (common AABB trap — darker borders fall out of the blob).
  const artY0 = card.y0 + Math.round((card.y1 - card.y0) * 0.14);
  const artY1 = card.y0 + Math.round((card.y1 - card.y0) * 0.55);
  for (let y = artY0; y < artY1; y++) {
    for (let x = card.x0 + 6; x < card.x1 - 6; x++) data[y * w + x] = 235;
  }
  // Darker bottom strip (collector number).
  const botY0 = card.y0 + Math.round((card.y1 - card.y0) * 0.88);
  for (let y = botY0; y < card.y1; y++) {
    for (let x = card.x0; x < card.x1; x++) data[y * w + x] = 140;
  }
  if (opts?.fingers) {
    for (let y = card.y0 + 40; y < card.y0 + 120; y++) {
      for (let x = Math.max(0, card.x0 - 10); x < card.x0 + 8; x++) data[y * w + x] = 210;
    }
  }
  if (opts?.tiltBright) {
    for (let y = card.y0; y < card.y1; y++) {
      for (let x = card.x1 - 12; x < Math.min(w, card.x1 + 6); x++) data[y * w + x] = 190;
    }
  }
  return { width: w, height: h, data, card };
}

/** Phone-like hand-held: card fills most of a tall frame (owner Jirachi-ex case). */
function jirachiHandHeld() {
  const W = 390;
  const H = 844;
  const side = 10;
  const cardW = W - side * 2;
  const cardH = Math.round(cardW / CARD_ASPECT);
  const y0 = Math.round((H - cardH) / 2) - 20;
  return paintCard(W, H, { x0: side, y0, x1: side + cardW, y1: y0 + cardH }, { fingers: true });
}

function insetTableCard() {
  const W = 720;
  const H = 1100;
  const cardW = 360;
  const cardH = Math.round(cardW / CARD_ASPECT);
  const x0 = 180;
  const y0 = 220;
  return paintCard(W, H, { x0, y0, x1: x0 + cardW, y1: y0 + cardH });
}

function tiltedInset() {
  // Axis-aligned bright rect approximating a mildly tilted card on a desk.
  const W = 640;
  const H = 960;
  const cardW = 280;
  const cardH = Math.round(cardW / CARD_ASPECT);
  const x0 = 160;
  const y0 = 180;
  return paintCard(W, H, { x0, y0, x1: x0 + cardW, y1: y0 + cardH }, { tiltBright: true, fingers: true });
}

function edgeFlushCard() {
  const W = 400;
  const H = 700;
  const cardW = 360;
  const cardH = Math.round(cardW / CARD_ASPECT);
  const x0 = 20;
  const y0 = H - cardH - 4;
  return paintCard(W, H, { x0, y0, x1: x0 + cardW, y1: y0 + cardH });
}

describe('margin-safe crop geometry', () => {
  it('keeps at least ~5% margin when the card is inset and the pad fits', () => {
    const scene = insetTableCard();
    const quad = fullFrameQuad();
    // Simulate a correct detection AABB around the known card (norm space).
    const { card, width, height } = scene;
    const detected = [
      { x: card.x0 / (width - 1), y: card.y0 / (height - 1) },
      { x: card.x1 / (width - 1), y: card.y0 / (height - 1) },
      { x: card.x1 / (width - 1), y: card.y1 / (height - 1) },
      { x: card.x0 / (width - 1), y: card.y1 / (height - 1) },
    ] as const;
    void quad;
    const crop = computeMarginCrop(width, height, [...detected], CROP_MARGIN);
    expect(crop.fullFrame).toBe(false);
    const check = cropContainsCardWithMargin(crop, card, { width, height }, 0.04);
    expect(check.ok).toBe(true);
    expect(check.left).toBeGreaterThanOrEqual(0.049);
    expect(check.right).toBeGreaterThanOrEqual(0.049);
    expect(check.top).toBeGreaterThanOrEqual(0.049);
    expect(check.bottom).toBeGreaterThanOrEqual(0.049);
  });

  it('never cuts inside the card when padding would leave the frame (shrink pad)', () => {
    const scene = edgeFlushCard();
    const { card, width, height } = scene;
    const detected = [
      { x: card.x0 / (width - 1), y: card.y0 / (height - 1) },
      { x: card.x1 / (width - 1), y: card.y0 / (height - 1) },
      { x: card.x1 / (width - 1), y: card.y1 / (height - 1) },
      { x: card.x0 / (width - 1), y: card.y1 / (height - 1) },
    ] as const;
    const crop = computeMarginCrop(width, height, [...detected], CROP_MARGIN);
    const check = cropContainsCardWithMargin(crop, card, { width, height }, 0.04);
    expect(check.ok).toBe(true);
    // Bottom is flush — padding shrunk rather than inventing fill.
    expect(crop.sy + crop.sh).toBeLessThanOrEqual(height);
    expect(crop.sx).toBeGreaterThanOrEqual(0);
  });

  it('hand-held Jirachi-like fill uses the full frame (no tight side crop)', () => {
    const scene = jirachiHandHeld();
    const result = detectCardQuad(scene);
    expect(result.skipCrop || result.method === 'full').toBe(true);
    const crop = computeMarginCrop(scene.width, scene.height, result.quad, CROP_MARGIN);
    // Full-frame path — processed image is the original (scaled), never tighter.
    expect(crop.fullFrame || (crop.sx === 0 && crop.sy === 0 && crop.sw === scene.width && crop.sh === scene.height)).toBe(
      true,
    );
    const check = cropContainsCardWithMargin(crop, scene.card, { width: scene.width, height: scene.height }, 0);
    expect(check.ok).toBe(true);
  });

  it('tilted card with fingers keeps all four edges inside the crop with margin', () => {
    const scene = tiltedInset();
    const result = detectCardQuad(scene);
    const crop = computeMarginCrop(scene.width, scene.height, result.quad, CROP_MARGIN);
    const check = cropContainsCardWithMargin(crop, scene.card, { width: scene.width, height: scene.height }, 0.03);
    expect(check.ok).toBe(true);
  });
});

describe('empty name OCR must not invent a closest card', () => {
  const cards: MatchCard[] = [
    {
      setId: 'sv8',
      setName: 'Surging Sparks',
      official: 191,
      total: 252,
      cardId: 'jirachi-ex',
      localId: '086',
      name: 'Jirachi ex',
    },
    {
      setId: 'sv8',
      setName: 'Surging Sparks',
      official: 191,
      total: 252,
      cardId: 'golisopod',
      localId: '050',
      name: 'Mega Golisopod ex',
    },
  ];

  it('returns no matches when name and number OCR are both empty', () => {
    const { matches } = rankMatches(
      {
        number: null,
        prefix: '',
        total: null,
        name: null,
        setCode: '',
        regulationMark: '',
        isPromo: false,
        collectionIndex: null,
        rawNumber: '',
        rawName: '',
      },
      cards,
    );
    expect(matches).toHaveLength(0);
  });

  it('does not rank an unrelated card by number alone without a name when totals disagree', () => {
    const { matches } = rankMatches(
      {
        number: 50,
        prefix: '',
        total: 999,
        name: null,
        setCode: '',
        regulationMark: '',
        isPromo: false,
        collectionIndex: null,
        hasHardFraction: true,
        rawNumber: '050/999',
        rawName: '',
      },
      cards,
    );
    expect(matches.every((m) => m.card.name !== 'Mega Golisopod ex' || m.nameScore > 0)).toBe(true);
  });
});
