import { describe, expect, it } from 'vitest';
import type { Slot } from '../data/types';
import {
  KNOWN_JUMBO_CARD_IDS,
  WATERMARKED_JUMBO_PRODUCT_IDS,
  artHasOversizeBanner,
  ensureJumboSlot,
  isJumboSlot,
  isJumboVariantKey,
  isKnownJumboCard,
  isTcgplayerProductImage,
  needsOversizeOverlay,
  productIdFromImageUrl,
} from './jumbo';

const baseSlot = (partial: Partial<Slot> & Pick<Slot, 'key' | 'cardId' | 'variantKey'>): Slot => ({
  localId: '104',
  name: 'Mewtwo',
  rarity: 'Promo',
  variantLabel: 'Holo',
  price: null,
  promo: true,
  sort: 0,
  ...partial,
});

describe('isJumboVariantKey', () => {
  it('detects jumbo as a size segment in the variant key', () => {
    expect(isJumboVariantKey('holo.jumbo')).toBe(true);
    expect(isJumboVariantKey('jumbo')).toBe(true);
    expect(isJumboVariantKey('holo.jumbo.set-logo')).toBe(true);
    expect(isJumboVariantKey('holo')).toBe(false);
    expect(isJumboVariantKey('holo.cosmos')).toBe(false);
    expect(isJumboVariantKey('normal.jumbostamp')).toBe(false);
  });
});

describe('isJumboSlot', () => {
  it('reads variantKey, Jumbo promos group, and labels', () => {
    expect(isJumboSlot({ variantKey: 'holo.jumbo' })).toBe(true);
    expect(isJumboSlot({ variantKey: 'holo' })).toBe(false);
    expect(isJumboSlot({ variantKey: 'holo', promoGroup: 'Jumbo promos' })).toBe(true);
    expect(isJumboSlot({ variantKey: 'holo', variantLabel: 'Holo · Jumbo' })).toBe(true);
    expect(isJumboSlot({ variantKey: 'holo', variantLabel: 'Oversized' })).toBe(true);
  });
});

describe('known jumbo catalog', () => {
  it('flags 30th Celebration figure-collection oversize cards', () => {
    expect(isKnownJumboCard('mep-104')).toBe(true);
    expect(isKnownJumboCard('mep-105')).toBe(true);
    expect(isKnownJumboCard('mep-099')).toBe(true);
    expect(isKnownJumboCard('mep-100')).toBe(true);
    expect(isKnownJumboCard('mep-106')).toBe(false);
    expect(KNOWN_JUMBO_CARD_IDS.has('mep-104')).toBe(true);
  });

  it('allowlists only watermarked jumbo product photos', () => {
    expect(WATERMARKED_JUMBO_PRODUCT_IDS.has(713269)).toBe(true);
    expect(WATERMARKED_JUMBO_PRODUCT_IDS.has(713270)).toBe(true);
    expect(WATERMARKED_JUMBO_PRODUCT_IDS.has(713289)).toBe(false); // Mewtwo standard
    expect(WATERMARKED_JUMBO_PRODUCT_IDS.has(713288)).toBe(false); // Mew standard
  });
});

describe('isTcgplayerProductImage / productIdFromImageUrl', () => {
  it('matches CDN product URLs for a known product id', () => {
    expect(isTcgplayerProductImage('https://tcgplayer-cdn.tcgplayer.com/product/713269_200w.jpg', 713269)).toBe(true);
    expect(isTcgplayerProductImage('https://tcgplayer-cdn.tcgplayer.com/product/713269_in_1000x1000.jpg', 713269)).toBe(true);
    expect(isTcgplayerProductImage('https://product-images.tcgplayer.com/fit-in/437x437/713269.jpg', 713269)).toBe(true);
    expect(isTcgplayerProductImage('https://tcgplayer-cdn.tcgplayer.com/product/713268_200w.jpg', 713269)).toBe(false);
    expect(productIdFromImageUrl('https://tcgplayer-cdn.tcgplayer.com/product/713289_200w.jpg')).toBe(713289);
  });

  it('rejects non-TCGplayer art', () => {
    expect(isTcgplayerProductImage('https://assets.tcgdex.net/en/me/mep/099/low.webp', 713269)).toBe(false);
    expect(isTcgplayerProductImage('https://images.pokemontcg.io/mep/99.png', 713269)).toBe(false);
    expect(isTcgplayerProductImage(undefined, 713269)).toBe(false);
  });
});

describe('artHasOversizeBanner / needsOversizeOverlay', () => {
  const jumboPhoto = {
    variantKey: 'holo.jumbo',
    tcgplayerProductId: 713269,
    image: 'https://tcgplayer-cdn.tcgplayer.com/product/713269_200w.jpg',
  };
  const mewtwoJumbo = {
    cardId: 'mep-104',
    variantKey: 'holo.jumbo',
    // Falls back to standard product art — must still get the overlay.
    image: 'https://tcgplayer-cdn.tcgplayer.com/product/713289_200w.jpg',
    tcgplayerProductId: 713289,
  };
  const mewJumbo = {
    cardId: 'mep-105',
    variantKey: 'holo.jumbo',
    promoGroup: 'Jumbo promos',
    image: 'https://tcgplayer-cdn.tcgplayer.com/product/713288_200w.jpg',
  };
  const standard = {
    variantKey: 'holo',
    tcgplayerProductId: 713268,
    image: 'https://tcgplayer-cdn.tcgplayer.com/product/713268_200w.jpg',
  };

  it('treats the jumbo listing photo as already watermarked (Greninja/Sylveon case)', () => {
    expect(artHasOversizeBanner(jumboPhoto)).toBe(true);
    expect(needsOversizeOverlay(jumboPhoto)).toBe(false);
  });

  it('adds an overlay for Mewtwo #104 and Mew jumbo even when art is a standard product photo', () => {
    expect(artHasOversizeBanner(mewtwoJumbo)).toBe(false);
    expect(needsOversizeOverlay(mewtwoJumbo)).toBe(true);
    expect(needsOversizeOverlay(mewJumbo)).toBe(true);
  });

  it('never overlays standard-size printings', () => {
    expect(needsOversizeOverlay(standard)).toBe(false);
    expect(artHasOversizeBanner(standard)).toBe(false);
  });

  it('overlays jumbo slots with pending/local art and no product photo', () => {
    expect(needsOversizeOverlay({ variantKey: 'holo.jumbo', image: 'art-pending/pending.webp' })).toBe(true);
    expect(needsOversizeOverlay({ variantKey: 'holo.jumbo' })).toBe(true);
  });
});

describe('ensureJumboSlot', () => {
  it('synthesizes a jumbo pocket for known cards that only have a standard printing', () => {
    const slots = [
      baseSlot({
        key: 'mep-104|holo',
        cardId: 'mep-104',
        variantKey: 'holo',
        variantLabel: 'Holo',
        tcgplayerProductId: 713289,
        image: 'https://tcgplayer-cdn.tcgplayer.com/product/713289_200w.jpg',
        price: 15,
      }),
    ];
    const out = ensureJumboSlot(slots);
    expect(out).toHaveLength(2);
    const jumbo = out.find((s) => s.variantKey === 'holo.jumbo')!;
    expect(jumbo.key).toBe('mep-104|holo.jumbo');
    expect(jumbo.variantLabel).toContain('Jumbo');
    expect(jumbo.tcgplayerProductId).toBeUndefined();
    expect(needsOversizeOverlay(jumbo)).toBe(true);
  });

  it('does not duplicate when a jumbo pocket already exists', () => {
    const slots = [
      baseSlot({ key: 'mep-104|holo', cardId: 'mep-104', variantKey: 'holo' }),
      baseSlot({ key: 'mep-104|holo.jumbo', cardId: 'mep-104', variantKey: 'holo.jumbo', variantLabel: 'Holo · Jumbo' }),
    ];
    expect(ensureJumboSlot(slots)).toHaveLength(2);
  });

  it('leaves non-jumbo cards alone', () => {
    const slots = [baseSlot({ key: 'mep-106|holo', cardId: 'mep-106', localId: '106', name: 'Ditto', variantKey: 'holo' })];
    expect(ensureJumboSlot(slots)).toHaveLength(1);
  });
});
