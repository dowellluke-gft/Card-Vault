/** Prev/next helpers for card-detail navigation over an ordered slot list. */

export type NavNeighbor<T extends { key: string }> = {
  index: number;
  prev: T | undefined;
  next: T | undefined;
  canPrev: boolean;
  canNext: boolean;
};

/** Resolve the current item's index and neighbors in `list` (by `key`). */
export function cardNavNeighbors<T extends { key: string }>(list: T[], currentKey: string): NavNeighbor<T> {
  const index = list.findIndex((item) => item.key === currentKey);
  if (index < 0) {
    return { index: -1, prev: undefined, next: undefined, canPrev: false, canNext: false };
  }
  const prev = index > 0 ? list[index - 1] : undefined;
  const next = index < list.length - 1 ? list[index + 1] : undefined;
  return {
    index,
    prev,
    next,
    canPrev: prev != null,
    canNext: next != null,
  };
}
