import { describe, expect, it } from 'vitest';
import { cardNavNeighbors } from './cardNav';

const list = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];

describe('cardNavNeighbors', () => {
  it('returns both neighbors in the middle', () => {
    expect(cardNavNeighbors(list, 'b')).toEqual({
      index: 1,
      prev: { key: 'a' },
      next: { key: 'c' },
      canPrev: true,
      canNext: true,
    });
  });

  it('disables prev at the start', () => {
    expect(cardNavNeighbors(list, 'a')).toEqual({
      index: 0,
      prev: undefined,
      next: { key: 'b' },
      canPrev: false,
      canNext: true,
    });
  });

  it('disables next at the end', () => {
    expect(cardNavNeighbors(list, 'c')).toEqual({
      index: 2,
      prev: { key: 'b' },
      next: undefined,
      canPrev: true,
      canNext: false,
    });
  });

  it('handles a single-item list', () => {
    expect(cardNavNeighbors([{ key: 'only' }], 'only')).toEqual({
      index: 0,
      prev: undefined,
      next: undefined,
      canPrev: false,
      canNext: false,
    });
  });

  it('handles an empty list or unknown key', () => {
    expect(cardNavNeighbors([], 'a')).toEqual({
      index: -1,
      prev: undefined,
      next: undefined,
      canPrev: false,
      canNext: false,
    });
    expect(cardNavNeighbors(list, 'missing')).toEqual({
      index: -1,
      prev: undefined,
      next: undefined,
      canPrev: false,
      canNext: false,
    });
  });
});
