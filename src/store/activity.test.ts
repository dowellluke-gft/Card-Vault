import { describe, expect, it } from 'vitest';
import {
  MAX_ACTIVITY_ENTRIES,
  pendingCount,
  pendingPlacements,
  reduceActivity,
  trimActivity,
  activityForSlot,
  type ActivityEntry,
} from './activity';

function base(partial: Partial<ActivityEntry> & Pick<ActivityEntry, 'id' | 'groupId' | 'kind' | 'at'>): ActivityEntry {
  return {
    setId: 'sv1',
    setName: 'Scarlet & Violet',
    slotKey: 'a|n',
    cardName: 'Pikachu',
    localId: '25',
    variantLabel: 'Normal',
    copyId: 'c1',
    copyName: 'Copy 1',
    locationLabel: 'Page 1 · pocket 1 (row 1, col 1)',
    page: 1,
    pocket: 1,
    ...partial,
  };
}

describe('reduceActivity', () => {
  it('appends purchases and derives pending', () => {
    const entry = base({ id: 'e1', groupId: 'g1', kind: 'purchase', at: 1 });
    const log = reduceActivity([], { type: 'append', entry });
    expect(pendingPlacements(log)).toHaveLength(1);
    expect(pendingCount(log)).toBe(1);
  });

  it('place → unplace → undone transitions', () => {
    let log = reduceActivity([], { type: 'append', entry: base({ id: 'e1', groupId: 'g1', kind: 'purchase', at: 1 }) });
    log = reduceActivity(log, { type: 'placed', groupId: 'g1', at: 2, id: 'e2' });
    expect(pendingCount(log)).toBe(0);
    expect(log.at(-1)?.kind).toBe('placed');

    log = reduceActivity(log, { type: 'unplaced', groupId: 'g1', at: 3, id: 'e3' });
    expect(pendingCount(log)).toBe(1);
    expect(pendingPlacements(log)[0].kind).toBe('unplaced');

    log = reduceActivity(log, { type: 'undone', groupId: 'g1', at: 4, id: 'e4' });
    expect(pendingCount(log)).toBe(0);
    expect(log.at(-1)?.kind).toBe('undone');
  });

  it('ignores invalid transitions', () => {
    const log = reduceActivity([], { type: 'append', entry: base({ id: 'e1', groupId: 'g1', kind: 'purchase', at: 1 }) });
    expect(reduceActivity(log, { type: 'unplaced', groupId: 'g1', at: 2, id: 'x' })).toEqual(log);
    expect(reduceActivity(log, { type: 'placed', groupId: 'missing', at: 2, id: 'x' })).toEqual(log);
  });

  it('tracks added/removed and sealed appends', () => {
    let log = reduceActivity([], {
      type: 'append',
      entry: base({ id: 'a1', groupId: 'a1', kind: 'added', at: 1 }),
    });
    log = reduceActivity(log, {
      type: 'append',
      entry: base({ id: 'a2', groupId: 'a2', kind: 'removed', at: 2 }),
    });
    log = reduceActivity(log, {
      type: 'append',
      entry: {
        id: 's1',
        groupId: 's1',
        at: 3,
        kind: 'sealed_added',
        setId: 'sv1',
        setName: 'Scarlet & Violet',
        sealedId: '9',
        sealedName: 'Booster Box',
        sealedQty: 1,
        sealedPrevQty: 0,
      },
    });
    expect(log.map((e) => e.kind)).toEqual(['added', 'removed', 'sealed_added']);
    expect(activityForSlot(log, 'sv1', 'a|n').map((e) => e.kind)).toEqual(['removed', 'added']);
  });
});

describe('trimActivity', () => {
  it('keeps pending groups even when capping', () => {
    const pending = base({ id: 'p0', groupId: 'pending-g', kind: 'purchase', at: 0 });
    const many: ActivityEntry[] = [pending];
    for (let i = 1; i <= MAX_ACTIVITY_ENTRIES + 50; i++) {
      many.push(base({ id: `x${i}`, groupId: `x${i}`, kind: 'added', at: i }));
    }
    const trimmed = trimActivity(many);
    expect(trimmed.length).toBeLessThanOrEqual(MAX_ACTIVITY_ENTRIES);
    expect(trimmed.some((e) => e.groupId === 'pending-g')).toBe(true);
    expect(pendingCount(trimmed)).toBe(1);
  });
});
