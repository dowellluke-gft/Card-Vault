// 30th Celebration Pikachu collection stamps print NN/30 next to the 30th logo.
// That index is NOT the card's collector number — the real number is the bottom-left
// NNN/TTT (e.g. 052/128). Map the collection index onto the binder/catalog entry.

/** Official size of the stamped Pikachu celebration run. */
export const CELEBRATION_COLLECTION_TOTAL = 30;

/**
 * In TCGdex set `30th`, the 30 stamped Pikachu printings are localIds 023–052
 * (index 1 → 023 … index 30 → 052). Binder pockets use those same card ids.
 */
const PIKACHU_COLLECTION_LOCAL_BASE = 22;

export interface CelebrationBinding {
  /** 1–30 stamp index. */
  index: number;
  setId: '30th';
  cardId: string;
  localId: string;
  /** Printed collector number on the card (within the 30th set). */
  originalNumber: number;
  /** Printed set total on the card (30th official count). */
  originalTotal: number;
  name: string;
}

/** True when a fraction is the celebration collection stamp, not a set size. */
export function isCelebrationCollectionFraction(number: number, total: number): boolean {
  return (
    Number.isFinite(number) &&
    Number.isFinite(total) &&
    total === CELEBRATION_COLLECTION_TOTAL &&
    number >= 1 &&
    number <= CELEBRATION_COLLECTION_TOTAL
  );
}

/** Map NN/30 → the 30th Celebration binder/catalog Pikachu entry. */
export function celebrationBindingFromIndex(index: number): CelebrationBinding | null {
  if (!Number.isFinite(index) || index < 1 || index > CELEBRATION_COLLECTION_TOTAL) return null;
  const originalNumber = PIKACHU_COLLECTION_LOCAL_BASE + index;
  const localId = String(originalNumber).padStart(3, '0');
  return {
    index,
    setId: '30th',
    cardId: `30th-${localId}`,
    localId,
    originalNumber,
    originalTotal: 128,
    name: 'Pikachu',
  };
}

/** Inverse: a 30th Pikachu localId 023–052 → collection index. */
export function celebrationIndexFromLocalId(localId: string): number | null {
  const parts = localId.trim().match(/^0*(\d+)$/);
  if (!parts) return null;
  const n = Number(parts[1]);
  if (n < 23 || n > 52) return null;
  return n - PIKACHU_COLLECTION_LOCAL_BASE;
}

export function isThirtiethCelebrationSet(setId: string | undefined | null): boolean {
  return setId === '30th' || setId === '30th-c';
}
