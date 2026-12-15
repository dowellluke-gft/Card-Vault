import { describe, expect, it } from 'vitest';
import {
  binderShellVars,
  binderTone,
  contrastingInk,
  normalizeBinderColor,
  relativeLuminance,
} from './binderColor';

describe('normalizeBinderColor', () => {
  it('accepts #rgb and #rrggbb', () => {
    expect(normalizeBinderColor('#AbC')).toBe('#aabbcc');
    expect(normalizeBinderColor('#20283A')).toBe('#20283a');
  });

  it('rejects garbage', () => {
    expect(normalizeBinderColor('red')).toBeUndefined();
    expect(normalizeBinderColor('#12')).toBeUndefined();
    expect(normalizeBinderColor(null)).toBeUndefined();
  });
});

describe('contrast helpers', () => {
  it('treats white as light and navy as dark', () => {
    expect(binderTone('#c5c9d2')).toBe('light');
    expect(binderTone('#20283a')).toBe('dark');
    expect(relativeLuminance('#ffffff')).toBeGreaterThan(0.9);
  });

  it('picks dark ink on light binders and light ink on dark', () => {
    expect(contrastingInk('#c5c9d2')).toBe('#1b2233');
    expect(contrastingInk('#1a1a1e')).toBe('#eef2fa');
  });
});

describe('binderShellVars', () => {
  it('returns null when unset so the default CSS keeps the current look', () => {
    expect(binderShellVars(undefined)).toBeNull();
    expect(binderShellVars(null)).toBeNull();
  });

  it('exposes shell tokens for a custom color', () => {
    const v = binderShellVars('#8b1e24');
    expect(v?.hex).toBe('#8b1e24');
    expect(v?.tone).toBe('dark');
    expect(v?.style['--binder']).toBe('#8b1e24');
    expect(v?.style['--binder-ink']).toBe('#eef2fa');
  });
});
