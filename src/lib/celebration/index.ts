import { originFromElement, originFromEvent, runCelebration, stopCelebration, type CelebrateOrigin } from './canvas';
import { celebrationsEnabled } from './settings';
import { selectCelebrationTier } from './tiers';

export { CELEBRATION_TIERS, selectCelebrationTier, MAX_LIVE_PARTICLES, MAX_DEVICE_PIXEL_RATIO } from './tiers';
export type { CelebrationTier, CelebrationKind } from './tiers';
export { celebrationsEnabled, setCelebrationsEnabled, useCelebrationsEnabled } from './settings';
export { originFromEvent, originFromElement, stopCelebration };
export type { CelebrateOrigin };

export type CelebrateOwnedOpts = {
  /** Card market / my price in USD. Missing → lowest tier. */
  price?: number | null;
  /** Screen coordinates (or derived from a click). Falls back to viewport center. */
  origin?: CelebrateOrigin | null;
};

/**
 * Fire a value-scaled celebration when a card becomes owned.
 * No-ops when celebrations are off. Does not block the UI.
 */
export function celebrateOwned(opts: CelebrateOwnedOpts = {}): void {
  if (!celebrationsEnabled()) return;
  if (typeof window === 'undefined') return;
  const tier = selectCelebrationTier(opts.price);
  void runCelebration(tier, opts.origin ?? null);
}
