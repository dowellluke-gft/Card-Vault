import { describe, expect, it } from 'vitest';
import { firstAvailableCopy } from './purchase';
import type { SetCollection } from './types';

function sc(owned: SetCollection['owned'], copies = 3): SetCollection {
  return {
    copies: Array.from({ length: copies }, (_, i) => ({ id: `c${i + 1}`, name: `Copy ${i + 1}` })),
    owned,
    extras: {},
    updatedAt: 1,
  };
}

describe('firstAvailableCopy', () => {
  const key = 'bulbasaur|normal';

  it('returns the first copy that does not own the slot', () => {
    expect(firstAvailableCopy(sc({}), key)).toEqual({ ok: true, copy: { id: 'c1', name: 'Copy 1' }, index: 0 });
    expect(firstAvailableCopy(sc({ c1: { [key]: { c: 'NM' } } }), key)).toEqual({
      ok: true,
      copy: { id: 'c2', name: 'Copy 2' },
      index: 1,
    });
    expect(firstAvailableCopy(sc({ c1: { [key]: { c: 'NM' } }, c2: { [key]: { c: 'LP' } } }), key)).toEqual({
      ok: true,
      copy: { id: 'c3', name: 'Copy 3' },
      index: 2,
    });
  });

  it('is first-come-first-serve in copies array order, not by name', () => {
    const custom: SetCollection = {
      copies: [
        { id: 'c2', name: 'Copy 2' },
        { id: 'c1', name: 'Copy 1' },
      ],
      owned: { c2: { [key]: { c: 'NM' } } },
      extras: {},
      updatedAt: 1,
    };
    const r = firstAvailableCopy(custom, key);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.copy.id).toBe('c1');
  });

  it('treats variants / slot keys independently', () => {
    const reverse = 'bulbasaur|reverse';
    const collection = sc({ c1: { [key]: { c: 'NM' } } });
    expect(firstAvailableCopy(collection, reverse)).toMatchObject({ ok: true, copy: { id: 'c1' } });
    expect(firstAvailableCopy(collection, key)).toMatchObject({ ok: true, copy: { id: 'c2' } });
  });

  it('reports all-owned when every copy has the slot', () => {
    const full = sc({
      c1: { [key]: { c: 'NM' } },
      c2: { [key]: { c: 'NM' } },
      c3: { [key]: { c: 'NM' } },
    });
    expect(firstAvailableCopy(full, key)).toEqual({ ok: false, reason: 'all-owned' });
  });

  it('prefers filtered copy names before falling back to FCFS', () => {
    // Copy 1 still needs it, but the shopping list is filtered to Copy 2 + Copy 3.
    expect(firstAvailableCopy(sc({}), key, ['Copy 2', 'Copy 3'])).toEqual({
      ok: true,
      copy: { id: 'c2', name: 'Copy 2' },
      index: 1,
    });
    // Preferred copies already own it → fall back to Copy 1.
    expect(
      firstAvailableCopy(sc({ c2: { [key]: { c: 'NM' } }, c3: { [key]: { c: 'NM' } } }), key, ['Copy 2', 'Copy 3']),
    ).toEqual({ ok: true, copy: { id: 'c1', name: 'Copy 1' }, index: 0 });
  });
});
