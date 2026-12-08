// Where a confirmed scan goes: the next missing binder copy, or bulk.
import { firstAvailableCopy } from '../../store/purchase';
import type { CollectionState, CopyInfo } from '../../store/types';

export type ScanDestination =
  | { kind: 'binder'; copy: CopyInfo }
  | { kind: 'bulk'; reason: 'no-binder' | 'all-owned' };

/**
 * A set counts as "in the binder" only when the user already has a collection for it.
 * Scanning does not start a new binder on its own.
 */
export function scanDestination(sets: CollectionState['sets'], setId: string, slotKey: string): ScanDestination {
  const sc = sets[setId];
  if (!sc || !sc.copies?.length) return { kind: 'bulk', reason: 'no-binder' };
  const target = firstAvailableCopy(sc, slotKey);
  if (!target.ok) return { kind: 'bulk', reason: 'all-owned' };
  return { kind: 'binder', copy: target.copy };
}
