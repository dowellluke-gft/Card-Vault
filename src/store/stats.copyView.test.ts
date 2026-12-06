import { describe, expect, it } from 'vitest';
import { ALL, defaultCopyView, resolveCopyView, shortCopyLabel } from './stats';

describe('defaultCopyView', () => {
  it('returns All copies when there are multiple binders', () => {
    expect(defaultCopyView({ copies: [{ id: 'c1', name: 'Copy 1' }, { id: 'c2', name: 'Copy 2' }] })).toBe(ALL);
  });

  it('returns the only copy when there is one', () => {
    expect(defaultCopyView({ copies: [{ id: 'c1', name: 'Main' }] })).toBe('c1');
  });
});

describe('resolveCopyView', () => {
  const multi = {
    copies: [
      { id: 'c1', name: 'Copy 1' },
      { id: 'c2', name: 'Copy 2' },
    ],
  };

  it('keeps a remembered single copy', () => {
    expect(resolveCopyView('c2', multi)).toBe('c2');
  });

  it('keeps All copies when still multi', () => {
    expect(resolveCopyView(ALL, multi)).toBe(ALL);
  });

  it('drops All copies when only one binder remains', () => {
    expect(resolveCopyView(ALL, { copies: [{ id: 'c1', name: 'Copy 1' }] })).toBe('c1');
  });

  it('falls back when the remembered copy was deleted', () => {
    expect(resolveCopyView('c9', multi)).toBe(ALL);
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
