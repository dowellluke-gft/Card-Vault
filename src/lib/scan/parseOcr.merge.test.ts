import { describe, expect, it } from 'vitest';
import { mergeParsedReads, parseCardOcr, parseStrength } from './parseOcr';

describe('30th Celebration dual numbers + merge', () => {
  it('prefers 052/128 over the 30/30 collection stamp', () => {
    const parsed = parseCardOcr({
      numberText: 'J 30C EN\n052/128 30/30',
      nameText: 'BASIC\nPikachu\nHP 70',
    });
    expect(parsed.number).toBe(52);
    expect(parsed.total).toBe(128);
    expect(parsed.collectionIndex).toBe(30);
    expect(parsed.name).toBe('Pikachu');
    expect(parsed.hasHardFraction).toBe(true);
  });

  it('keeps collectionIndex when only the stamp is readable', () => {
    const parsed = parseCardOcr({ numberText: '30/30', nameText: 'SUA Re pee' });
    expect(parsed.number).toBeNull();
    expect(parsed.total).toBeNull();
    expect(parsed.collectionIndex).toBe(30);
    expect(parsed.name).toBe('Pikachu');
    expect(parsed.setCode).toBe('30C');
  });

  it('merges a weak processed read with a strong original read', () => {
    const processed = parseCardOcr({ numberText: '30/30', nameText: '###' });
    const original = parseCardOcr({ numberText: '052/128', nameText: 'Pikachu' });
    const merged = mergeParsedReads(processed, original);
    expect(merged.number).toBe(52);
    expect(merged.total).toBe(128);
    expect(merged.collectionIndex).toBe(30);
    expect(merged.name).toBe('Pikachu');
    expect(parseStrength(merged)).toBeGreaterThan(parseStrength(processed));
  });
});
