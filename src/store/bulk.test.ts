import { describe, expect, it } from 'vitest';
import { addBulk, emptyBulkLists, mergeBulkLists, removeBulk, setBulkNote, setBulkQuantity, type BulkDraft } from './bulk';

const draft: BulkDraft = {
  setId: 'sv6.5',
  setName: 'Shrouded Fable',
  slotKey: 'fen|normal',
  cardId: 'fen',
  cardName: 'Fennekin',
  localId: '011',
  variantLabel: 'Normal',
  qty: 1,
  conditionNote: ' pack fresh ',
};

describe('bulk rows', () => {
  it('adds a row and stacks another scan of the same printing', () => {
    const first = addBulk(emptyBulkLists(), draft, 'b1', 10);
    expect(first.kind).toBe('bulk_added');
    expect(first.entry.qty).toBe(1);
    expect(first.entry.conditionNote).toBe('pack fresh');
    const second = addBulk(first.lists, { ...draft, qty: 2 }, 'b2', 20);
    expect(second.kind).toBe('bulk_updated');
    expect(second.entry.id).toBe('b1');
    expect(second.entry.qty).toBe(3);
    expect(second.lists.bulk).toHaveLength(1);
  });

  it('lowers quantity and removes the row at zero', () => {
    const added = addBulk(emptyBulkLists(), { ...draft, qty: 2 }, 'b1', 10);
    const lowered = setBulkQuantity(added.lists, 'b1', 1, 20);
    expect(lowered?.entry.qty).toBe(1);
    expect(lowered?.kind).toBe('bulk_updated');
    const gone = setBulkQuantity(lowered!.lists, 'b1', 0, 30);
    expect(gone?.kind).toBe('bulk_removed');
    expect(gone?.lists.bulk).toHaveLength(0);
    expect(gone?.lists.deletedBulkIds).toContain('b1');
  });

  it('stores a short condition note', () => {
    const added = addBulk(emptyBulkLists(), draft, 'b1', 10);
    const noted = setBulkNote(added.lists, 'b1', 'lightly played', 20);
    expect(noted?.entry.conditionNote).toBe('lightly played');
    expect(setBulkNote(noted!.lists, 'b1', '   ', 30)?.entry.conditionNote).toBeUndefined();
  });

  it('merges two devices by newer edit, and adds quantities for separate offline adds', () => {
    const left = addBulk(emptyBulkLists(), draft, 'b1', 10).entry;
    const right = { ...left, qty: 4, updatedAt: 50 };
    const newer = mergeBulkLists([left], [right], [], []);
    expect(newer.bulk?.[0].qty).toBe(4);

    const other = addBulk(emptyBulkLists(), draft, 'b2', 40).entry;
    const summed = mergeBulkLists([left], [other], [], []);
    expect(summed.bulk).toHaveLength(1);
    expect(summed.bulk?.[0].qty).toBe(2);
    expect(summed.deletedBulkIds?.length).toBe(1);

    const removed = removeBulk(emptyBulkLists([right]), 'b1', 60)!;
    const keptDeleted = mergeBulkLists(removed.lists.bulk, [right], removed.lists.deletedBulkIds, []);
    expect(keptDeleted.bulk).toBeUndefined();
    expect(keptDeleted.deletedBulkIds).toContain('b1');
  });
});
