import { describe, expect, it } from 'vitest';
import { emptyCollection, type CollectionState, type SetCollection } from '../store/types';
import {
  buildSpareLines,
  bulkQtyFor,
  filterSpareLines,
  sortSpareLines,
  spareQtyFor,
} from './spares';

function set(partial: Partial<SetCollection> = {}): SetCollection {
  return {
    copies: [{ id: 'c1', name: 'Copy 1' }],
    owned: {},
    extras: {},
    updatedAt: 1,
    ...partial,
  };
}

describe('spare helpers', () => {
  it('sums bulk qty for a printing', () => {
    expect(
      bulkQtyFor(
        [
          {
            id: 'b1',
            setId: 'sv1',
            setName: 'SV',
            slotKey: 'a|n',
            cardId: 'a',
            cardName: 'A',
            localId: '1',
            variantLabel: 'Normal',
            qty: 2,
            addedAt: 1,
            updatedAt: 1,
          },
          {
            id: 'b2',
            setId: 'sv1',
            setName: 'SV',
            slotKey: 'a|n',
            cardId: 'a',
            cardName: 'A',
            localId: '1',
            variantLabel: 'Normal',
            qty: 1,
            addedAt: 1,
            updatedAt: 1,
          },
        ],
        'sv1',
        'a|n',
      ),
    ).toBe(3);
  });

  it('adds extras and bulk for spareQtyFor', () => {
    expect(
      spareQtyFor(
        set({ extras: { 'a|n': 2 } }),
        [
          {
            id: 'b1',
            setId: 'sv1',
            setName: 'SV',
            slotKey: 'a|n',
            cardId: 'a',
            cardName: 'A',
            localId: '1',
            variantLabel: 'Normal',
            qty: 3,
            addedAt: 1,
            updatedAt: 1,
          },
        ],
        'sv1',
        'a|n',
      ),
    ).toBe(5);
  });

  it('builds separate bulk and extras lines without merging counts', () => {
    const collection: CollectionState = {
      ...emptyCollection(),
      sets: { sv1: set({ extras: { 'a|n': 2 } }) },
      bulk: [
        {
          id: 'b1',
          setId: 'sv1',
          setName: 'Scarlet',
          slotKey: 'a|n',
          cardId: 'a',
          cardName: 'Pikachu',
          localId: '25',
          variantLabel: 'Normal',
          qty: 4,
          addedAt: 10,
          updatedAt: 10,
        },
      ],
    };
    const lines = buildSpareLines(collection, {
      setId: 'sv1',
      slotsBySet: {
        sv1: [{ key: 'a|n', name: 'Pikachu', localId: '25', variantLabel: 'Normal', rarity: 'Common', image: '', price: 1 } as never],
      },
      setNameOf: () => 'Scarlet',
    });
    expect(lines).toHaveLength(2);
    expect(lines.find((l) => l.source === 'bulk')?.qty).toBe(4);
    expect(lines.find((l) => l.source === 'extra')?.qty).toBe(2);
  });

  it('filters and sorts spare lines', () => {
    const lines = buildSpareLines({
      ...emptyCollection(),
      bulk: [
        {
          id: 'b1',
          setId: 'sv1',
          setName: 'Zeta',
          slotKey: 'z|n',
          cardId: 'z',
          cardName: 'Zapdos',
          localId: '1',
          variantLabel: 'Normal',
          price: 10,
          qty: 1,
          addedAt: 1,
          updatedAt: 1,
        },
        {
          id: 'b2',
          setId: 'sv2',
          setName: 'Alpha',
          slotKey: 'a|n',
          cardId: 'a',
          cardName: 'Abra',
          localId: '2',
          variantLabel: 'Holo',
          price: 5,
          qty: 3,
          addedAt: 2,
          updatedAt: 2,
        },
      ],
    });
    expect(filterSpareLines(lines, { q: 'abra' })).toHaveLength(1);
    expect(sortSpareLines(lines, 'qty')[0].cardName).toBe('Abra');
    expect(sortSpareLines(lines, 'set')[0].setName).toBe('Alpha');
  });
});
