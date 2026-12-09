import { describe, expect, it } from 'vitest';
import {
  celebrationBindingFromIndex,
  celebrationIndexFromLocalId,
  isCelebrationCollectionFraction,
} from './celebrationIndex';

describe('celebrationIndex', () => {
  it('recognizes NN/30 as the celebration collection stamp', () => {
    expect(isCelebrationCollectionFraction(30, 30)).toBe(true);
    expect(isCelebrationCollectionFraction(1, 30)).toBe(true);
    expect(isCelebrationCollectionFraction(52, 128)).toBe(false);
    expect(isCelebrationCollectionFraction(30, 128)).toBe(false);
  });

  it('maps collection index 30 → 30th-052 binder entry', () => {
    const binding = celebrationBindingFromIndex(30);
    expect(binding).toEqual({
      index: 30,
      setId: '30th',
      cardId: '30th-052',
      localId: '052',
      originalNumber: 52,
      originalTotal: 128,
      name: 'Pikachu',
    });
    expect(celebrationIndexFromLocalId('052')).toBe(30);
    expect(celebrationIndexFromLocalId('023')).toBe(1);
  });
});
