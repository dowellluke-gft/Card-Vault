import { describe, expect, it } from 'vitest';
import type { SetCollection } from '../../store/types';
import { scanDestination } from './destination';

function setWith(owned: SetCollection['owned'], copies = 2): SetCollection {
  return {
    copies: Array.from({ length: copies }, (_, i) => ({ id: `c${i + 1}`, name: `Copy ${i + 1}` })),
    owned,
    extras: {},
    updatedAt: 1,
  };
}

describe('scanDestination', () => {
  const key = 'fen|normal';

  it('sends a card to bulk when that set is not in the binder', () => {
    expect(scanDestination({}, 'sv6.5', key)).toEqual({ kind: 'bulk', reason: 'no-binder' });
  });

  it('uses the same first-copy order as a purchase', () => {
    const sets = { 'sv6.5': setWith({ c1: { [key]: { c: 'NM' } } }) };
    expect(scanDestination(sets, 'sv6.5', key)).toEqual({ kind: 'binder', copy: { id: 'c2', name: 'Copy 2' } });
  });

  it('sends a fully owned printing to bulk', () => {
    const sets = {
      'sv6.5': setWith({
        c1: { [key]: { c: 'NM' } },
        c2: { [key]: { c: 'LP' } },
      }),
    };
    expect(scanDestination(sets, 'sv6.5', key)).toEqual({ kind: 'bulk', reason: 'all-owned' });
  });
});
