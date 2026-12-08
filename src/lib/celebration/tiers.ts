/**
 * Value-scaled celebration tiers for newly owned binder cards.
 * Price is USD market (or “my”) price already on the slot; missing price = lowest tier.
 */

export type CelebrationKind = 'confetti' | 'cannons' | 'fireworks' | 'grand';

export interface CelebrationTier {
  id: 'tiny' | 'modest' | 'big' | 'fireworks' | 'grand';
  /** Inclusive lower bound (USD). Null price / below this uses the first matching tier. */
  minPrice: number;
  /** Exclusive upper bound; Infinity for the top tier. */
  maxPrice: number;
  label: string;
  kind: CelebrationKind;
  /** Soft cap on active confetti / spark particles. */
  particleCount: number;
  durationMs: number;
  /** Number of firework bursts (0 = none). */
  fireworkBursts: number;
  /** Palette used for confetti / firework sparks. */
  colors: readonly string[];
  /** Extra gold shimmer dots for the grand finale. */
  sparkle: boolean;
}

/**
 * Single source of truth for drama scaling. Tune particle counts / durations here.
 *
 * | Tier      | Price (USD) | Particles | Duration | Effect                         | Palette idea      |
 * |-----------|-------------|-----------|----------|--------------------------------|-------------------|
 * | tiny      | < $2        | 28        | 1000ms   | Small center burst             | Soft pastels      |
 * | modest    | $2 – <$10   | 72        | 1800ms   | Modest confetti                | Bright mixed      |
 * | big       | $10 – <$30  | 150       | 2500ms   | Dual-side cannons              | Rich jewel tones  |
 * | fireworks | $30 – <$75  | 200       | 3500ms   | Fireworks + confetti           | Vivid neons       |
 * | grand     | $75+        | 260       | 5000ms   | Staggered fireworks + shimmer  | Gold / warm white |
 */
export const CELEBRATION_TIERS: readonly CelebrationTier[] = [
  {
    id: 'tiny',
    minPrice: 0,
    maxPrice: 2,
    label: 'Tiny burst',
    kind: 'confetti',
    particleCount: 28,
    durationMs: 1000,
    fireworkBursts: 0,
    colors: ['#7eb8da', '#a8d5a2', '#f0c987', '#e8a0b0', '#c5b4e3'],
    sparkle: false,
  },
  {
    id: 'modest',
    minPrice: 2,
    maxPrice: 10,
    label: 'Modest confetti',
    kind: 'confetti',
    particleCount: 72,
    durationMs: 1800,
    fireworkBursts: 0,
    colors: ['#3b82f6', '#22c55e', '#eab308', '#ef4444', '#a855f7', '#f97316'],
    sparkle: false,
  },
  {
    id: 'big',
    minPrice: 10,
    maxPrice: 30,
    label: 'Big cannons',
    kind: 'cannons',
    particleCount: 150,
    durationMs: 2500,
    fireworkBursts: 0,
    colors: ['#2563eb', '#dc2626', '#16a34a', '#ca8a04', '#9333ea', '#db2777', '#0891b2'],
    sparkle: false,
  },
  {
    id: 'fireworks',
    minPrice: 30,
    maxPrice: 75,
    label: 'Fireworks + confetti',
    kind: 'fireworks',
    particleCount: 200,
    durationMs: 3500,
    fireworkBursts: 3,
    colors: ['#ff4d6d', '#ffd60a', '#4cc9f0', '#7209b7', '#80ffdb', '#f72585', '#4895ef'],
    sparkle: false,
  },
  {
    id: 'grand',
    minPrice: 75,
    maxPrice: Infinity,
    label: 'Grand finale',
    kind: 'grand',
    particleCount: 260,
    durationMs: 5000,
    fireworkBursts: 6,
    colors: ['#fbbf24', '#f59e0b', '#fde68a', '#fff7ed', '#eab308', '#d97706', '#fef3c7'],
    sparkle: true,
  },
] as const;

/** Absolute ceiling for live particles (confetti + sparks + shimmer), independent of tier. */
export const MAX_LIVE_PARTICLES = 420;

/** Cap devicePixelRatio so iPhone Retina canvases stay cheap. */
export const MAX_DEVICE_PIXEL_RATIO = 2;

/**
 * Pick a tier from a card’s USD price. `null` / `undefined` / non-finite / negative → tiny (lowest).
 */
export function selectCelebrationTier(price: number | null | undefined): CelebrationTier {
  const p = price == null || !Number.isFinite(price) || price < 0 ? 0 : price;
  for (let i = CELEBRATION_TIERS.length - 1; i >= 0; i--) {
    const t = CELEBRATION_TIERS[i];
    if (p >= t.minPrice) return t;
  }
  return CELEBRATION_TIERS[0];
}
