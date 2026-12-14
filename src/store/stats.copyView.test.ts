import { describe, expect, it } from 'vitest';
import { ALL, BULK, defaultCopyView, resolveCopyView, shortCopyLabel } from './stats';

const multi = {
  copies: [
    { id: 'c1', name: 'Copy 1' },
    { id: 'c2', name: 'Copy 2' },
    { id: 'c3', name: 'Copy 3' },
    { id: 'c4', name: 'Copy 4' },
  ],
};

describe('defaultCopyView (binder open)', () => {
  it('opens multi-copy sets on All copies', () => {
    expect(defaultCopyView(multi)).toBe(ALL);
  });

  it('opens a single-copy set on that copy', () => {
    expect(defaultCopyView({ copies: [{ id: 'c1', name: 'Main' }] })).toBe('c1');
  });

  it('ignores a previously stored single-copy pick when deciding the open default', () => {
    // Binder mounts with defaultCopyView(sc) — a leftover sessionStorage "c1" must not win.
    const storedFromEarlierVisit = 'c1';
    expect(defaultCopyView(multi)).toBe(ALL);
    expect(defaultCopyView(multi)).not.toBe(storedFromEarlierVisit);
  });
});

describe('resolveCopyView (mid-visit)', () => {
  it('keeps a copy the user selected during this visit', () => {
    expect(resolveCopyView('c2', multi)).toBe('c2');
  });

  it('keeps All copies when still multi', () => {
    expect(resolveCopyView(ALL, multi)).toBe(ALL);
  });

  it('drops All copies when only one binder remains', () => {
    expect(resolveCopyView(ALL, { copies: [{ id: 'c1', name: 'Copy 1' }] })).toBe('c1');
  });

  it('falls back to All copies when the selected copy was deleted', () => {
    expect(resolveCopyView('c9', multi)).toBe(ALL);
  });

  it('keeps the Bulk tab selection', () => {
    expect(resolveCopyView(BULK, multi)).toBe(BULK);
    expect(resolveCopyView(BULK, { copies: [{ id: 'c1', name: 'Copy 1' }] })).toBe(BULK);
  });
});

describe('shortCopyLabel', () => {
  it('shortens "Copy N" to the number', () => {
    expect(shortCopyLabel('Copy 1', 0)).toBe('1');
    expect(shortCopyLabel('copy 12', 11)).toBe('12');
  });

  it('keeps short custom names and truncates long ones', () => {
    expect(shortCopyLabel('Main', 0)).toBe('Main');
    expect(shortCopyLabel('Binder A', 0)).toBe('Binde…');
  });

  it('uses the index for blank names', () => {
    expect(shortCopyLabel('   ', 2)).toBe('3');
  });
});
