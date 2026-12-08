import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CARD_ART, PENDING_ART, SEALED_PENDING_ART, hiResUrl, pickArt, publicUrl } from './images';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

interface GapCard {
  cardId: string;
  resolution: string;
  image: string | null;
  setId: string;
  number: string;
  name: string;
}

interface AuditFile {
  summary: { cardsChecked: number; unchecked: number; missingOrBroken: number; generated: number };
  cards: GapCard[];
  sealed: { productId: number; resolution: string; image: string | null }[];
}

function loadAudit(): AuditFile {
  const path = resolve(root, 'src/data/missing-art.json');
  if (!existsSync(path)) throw new Error('missing src/data/missing-art.json — run node scripts/audit-missing-art.mjs');
  return JSON.parse(readFileSync(path, 'utf8')) as AuditFile;
}

describe('card art resolution', () => {
  it('keeps a working catalog image and never returns an empty picture', () => {
    expect(pickArt({ cardId: 'base1-1', image: 'https://assets.tcgdex.net/en/base/base1/1/low.webp' }, {})).toBe(
      'https://assets.tcgdex.net/en/base/base1/1/low.webp',
    );
    expect(pickArt({ cardId: 'not-in-catalog' }, {})).toBe(PENDING_ART);
    expect(pickArt({ cardId: 'x', image: 'https://broken.example/a.webp' }, { x: { image: 'art-pending/x.webp', source: 'generated', replaces: true } })).toBe(
      'art-pending/x.webp',
    );
    expect(pickArt({ cardId: 'y' }, { y: { image: 'https://images.pokemontcg.io/sm35/1.png', source: 'pokemontcg' } })).toMatch(/^https:/);
  });

  it('builds a larger URL for the detail view without doubling a hires name', () => {
    expect(hiResUrl('https://assets.tcgdex.net/en/base/base1/1/low.webp')).toBe('https://assets.tcgdex.net/en/base/base1/1/high.webp');
    expect(hiResUrl('https://images.pokemontcg.io/sm35/1.png')).toBe('https://images.pokemontcg.io/sm35/1_hires.png');
    expect(hiResUrl('https://images.pokemontcg.io/sm35/1_hires.png')).toBe('https://images.pokemontcg.io/sm35/1_hires.png');
    expect(hiResUrl('https://tcgplayer-cdn.tcgplayer.com/product/1_200w.jpg')).toContain('_in_1000x1000.jpg');
    expect(hiResUrl('./art-pending/pending.webp')).toBe('./art-pending/pending.webp');
  });

  it('prefixes local art with the site base and leaves CDN URLs alone', () => {
    expect(publicUrl('art-pending/pending.webp', './')).toBe('./art-pending/pending.webp');
    expect(publicUrl('https://images.pokemontcg.io/sve/1.png', './')).toBe('https://images.pokemontcg.io/sve/1.png');
  });

  it('fails when a catalog card has no resolvable image or fallback', () => {
    const audit = loadAudit();
    expect(audit.summary.cardsChecked).toBeGreaterThan(10000);
    expect(audit.summary.unchecked).toBe(0);
    const pending = resolve(root, 'public', PENDING_ART);
    const sealedPending = resolve(root, 'public', SEALED_PENDING_ART);
    expect(existsSync(pending), PENDING_ART).toBe(true);
    expect(statSync(pending).size).toBeGreaterThan(500);
    expect(existsSync(sealedPending), SEALED_PENDING_ART).toBe(true);

    for (const card of audit.cards) {
      const fb = CARD_ART[card.cardId];
      expect(fb?.image, `${card.setId} #${card.number} ${card.name} (${card.cardId})`).toBeTruthy();
      const chosen = pickArt({ cardId: card.cardId, image: fb!.replaces ? 'https://broken.example/missing.webp' : undefined }, CARD_ART);
      expect(chosen, card.cardId).toBe(fb!.image);
      if (chosen.startsWith('art-pending/')) {
        const file = resolve(root, 'public', chosen);
        expect(existsSync(file), file).toBe(true);
        expect(statSync(file).size, file).toBeGreaterThan(500);
      } else {
        expect(chosen, card.cardId).toMatch(/^https:\/\//);
      }
    }

    for (const product of audit.sealed) {
      if (product.resolution === 'primary') continue;
      const image = product.image ?? '';
      expect(image, `sealed ${product.productId}`).toBeTruthy();
      if (image.startsWith('art-pending/')) {
        expect(existsSync(resolve(root, 'public', image)), image).toBe(true);
      }
    }
  });
});
