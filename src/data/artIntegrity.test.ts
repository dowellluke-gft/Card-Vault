import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CARD_ART, pickArt } from './images';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Cards #26 number-matched onto the wrong me55c scan (original print # ≠ TCGdex localId). */
const RESTORED = [
  { cardId: '30th-c-004', name: 'Genesect EX', mustInclude: 'me55c-11g', mustNot: 'me55c-4/' },
  { cardId: '30th-c-005', name: 'Misty', mustInclude: 'me55c-18', mustNot: 'me55c-5/' },
  { cardId: '30th-c-011', name: 'Crobat G', mustInclude: 'me55c-47', mustNot: 'me55c-11g' },
  { cardId: '30th-c-018', name: 'Gengar', mustInclude: 'me55c-94', mustNot: 'me55c-18/' },
  { cardId: '30th-c-019', name: 'Darkrai & Cresselia LEGEND', mustInclude: 'me55c-99', mustNot: 'me55c-19/' },
  { cardId: '30th-c-025', name: 'Scizor ex', mustInclude: 'me55c-108', mustNot: 'me55c-25/' },
] as const;

describe('Classic Collection art integrity', () => {
  it('keeps name-matched me55c scans for the six cards #26 jumbled', () => {
    for (const row of RESTORED) {
      const fb = CARD_ART[row.cardId];
      expect(fb?.image, row.cardId).toBeTruthy();
      expect(fb!.image, `${row.name} should be ${row.mustInclude}`).toContain(row.mustInclude);
      expect(fb!.image, `${row.name} must not still be ${row.mustNot}`).not.toContain(row.mustNot);
      expect(fb!.source).toBe('pokemontcg');
      expect(fb!.replaces ?? false).toBe(false);
    }
  });

  it('does not let a non-replacing fallback overwrite a working catalog image', () => {
    const working = 'https://assets.tcgdex.net/en/me/30th/001/low.webp';
    const wrong = 'https://images.scrydex.com/pokemon/me55c-18/small';
    expect(
      pickArt(
        { cardId: '30th-c-018', image: working },
        { '30th-c-018': { image: wrong, source: 'pokemontcg', replaces: false } },
      ),
    ).toBe(working);
  });

  it('still replaces a catalog URL only when the audit marked replaces', () => {
    const broken = 'https://assets.tcgdex.net/en/me/30th/B/low.webp';
    const fb = 'https://images.scrydex.com/pokemon/me55-B/small';
    expect(
      pickArt({ cardId: '30th-B', image: broken }, { '30th-B': { image: fb, source: 'pokemontcg', replaces: true } }),
    ).toBe(fb);
  });
});

describe('placeholder backfill stays name-checked', () => {
  it('uses TCGplayer product photos for MEP promos that now have a listing', () => {
    expect(CARD_ART['mep-111']?.image).toBe('https://tcgplayer-cdn.tcgplayer.com/product/730455_200w.jpg');
    expect(CARD_ART['mep-055']?.image).toContain('/709969_');
    expect(CARD_ART['mep-117']?.image).toContain('/731799_');
    expect(CARD_ART['mep-111']?.source).toBe('tcgplayer');
    expect(CARD_ART['mep-111']?.replaces ?? false).toBe(false);
  });

  it('does not invent art for MEP 120 or trainer-kit energies that have no photo', () => {
    expect(CARD_ART['mep-120']?.image).toBe('art-pending/mep-120.webp');
    expect(CARD_ART['tk-sm-r-1']?.image).toMatch(/^art-pending\//);
    expect(CARD_ART['tk-hs-g-20']?.image).toMatch(/^art-pending\//);
  });
});

describe('art audit recovery rules', () => {
  it('documents that recoverPtcg must name-match (guard against regressions in the script text)', () => {
    const src = readFileSync(resolve(root, 'scripts/audit-missing-art.mjs'), 'utf8');
    expect(src).toContain('name-verified only');
    expect(src).toContain('matchPtCard');
    expect(src).toContain('Number-only URL guesses are forbidden');
    // Blind constructed pokemontcg.io/{set}/{localId}.png guesses must stay gone.
    expect(src).not.toMatch(/images\.pokemontcg\.io\/\$\{ptId\}\/\$\{local\}/);
  });
});
