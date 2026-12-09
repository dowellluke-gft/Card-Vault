import { describe, expect, it } from 'vitest';
import {
  allSetRules,
  coverageReport,
  eraForSetCode,
  isValidRegulationMark,
  parseNumberByRules,
  setRuleById,
  totalsMatchSet,
} from './cardRules';

describe('cardRules data-driven catalog', () => {
  it('covers every TCGdex English set pulled into the catalog', () => {
    const report = coverageReport();
    expect(report.sets).toBeGreaterThan(150);
    expect(allSetRules().length).toBe(report.sets);
    expect(report.eras.sv).toBeGreaterThan(5);
    expect(report.eras.swsh).toBeGreaterThan(5);
    expect(report.withCode).toBeGreaterThan(50);
  });

  it('knows Scarlet & Violet / 30th Celebration rows', () => {
    const svi = setRuleById('sv01');
    expect(svi?.abbreviation).toBe('SVI');
    expect(svi?.era).toBe('sv');
    expect(svi?.official).toBe(198);
    expect(eraForSetCode('SVI')).toBe('sv');

    const thirtieth = setRuleById('30th');
    expect(thirtieth?.abbreviation).toBe('30C');
    expect(thirtieth?.official).toBe(128);
    expect(thirtieth?.era).toBe('mega');
    expect(totalsMatchSet('30th', 128)).toBe(true);
  });

  it('parses promo, subset, fraction, and celebration-index kinds', () => {
    expect(parseNumberByRules('TG11/TG30').kind).toBe('subset');
    expect(parseNumberByRules('SVP 044').kind).toBe('promo');
    expect(parseNumberByRules('052/128').kind).toBe('fraction');
    expect(parseNumberByRules('052/128').number).toBe(52);
    const stamp = parseNumberByRules('30/30');
    expect(stamp.kind).toBe('celebration-index');
    expect(stamp.collectionIndex).toBe(30);
    expect(stamp.number).toBeNull();
  });

  it('validates regulation marks D–J', () => {
    expect(isValidRegulationMark('G')).toBe(true);
    expect(isValidRegulationMark('J')).toBe(true);
    expect(isValidRegulationMark('A')).toBe(false);
  });
});
