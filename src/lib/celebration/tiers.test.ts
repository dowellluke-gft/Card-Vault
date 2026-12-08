import { describe, expect, it } from 'vitest';
import { CELEBRATION_TIERS, selectCelebrationTier } from './tiers';

describe('selectCelebrationTier', () => {
  it('maps missing / invalid prices to the tiny (lowest) tier', () => {
    expect(selectCelebrationTier(null).id).toBe('tiny');
    expect(selectCelebrationTier(undefined).id).toBe('tiny');
    expect(selectCelebrationTier(Number.NaN).id).toBe('tiny');
    expect(selectCelebrationTier(-1).id).toBe('tiny');
    expect(selectCelebrationTier(0).id).toBe('tiny');
    expect(selectCelebrationTier(1.99).id).toBe('tiny');
  });

  it('uses [min, max) bounds for each configured tier', () => {
    expect(selectCelebrationTier(2).id).toBe('modest');
    expect(selectCelebrationTier(9.99).id).toBe('modest');
    expect(selectCelebrationTier(10).id).toBe('big');
    expect(selectCelebrationTier(29.99).id).toBe('big');
    expect(selectCelebrationTier(30).id).toBe('fireworks');
    expect(selectCelebrationTier(74.99).id).toBe('fireworks');
    expect(selectCelebrationTier(75).id).toBe('grand');
    expect(selectCelebrationTier(500).id).toBe('grand');
  });

  it('exposes a contiguous tier table with sensible drama scaling', () => {
    expect(CELEBRATION_TIERS).toHaveLength(5);
    expect(CELEBRATION_TIERS[0].minPrice).toBe(0);
    expect(CELEBRATION_TIERS[CELEBRATION_TIERS.length - 1].maxPrice).toBe(Infinity);

    for (let i = 0; i < CELEBRATION_TIERS.length; i++) {
      const t = CELEBRATION_TIERS[i];
      expect(t.particleCount).toBeGreaterThan(0);
      expect(t.durationMs).toBeGreaterThan(0);
      expect(t.colors.length).toBeGreaterThan(0);
      if (i > 0) {
        const prev = CELEBRATION_TIERS[i - 1];
        expect(t.minPrice).toBe(prev.maxPrice);
        expect(t.particleCount).toBeGreaterThanOrEqual(prev.particleCount);
        expect(t.durationMs).toBeGreaterThanOrEqual(prev.durationMs);
      }
    }

    expect(selectCelebrationTier(1).kind).toBe('confetti');
    expect(selectCelebrationTier(5).kind).toBe('confetti');
    expect(selectCelebrationTier(15).kind).toBe('cannons');
    expect(selectCelebrationTier(40).kind).toBe('fireworks');
    expect(selectCelebrationTier(100).kind).toBe('grand');
    expect(selectCelebrationTier(100).sparkle).toBe(true);
    expect(selectCelebrationTier(100).fireworkBursts).toBeGreaterThan(selectCelebrationTier(40).fireworkBursts);
  });
});
