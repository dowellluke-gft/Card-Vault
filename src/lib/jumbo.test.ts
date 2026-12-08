import { describe, expect, it } from 'vitest';
import {
  artHasOversizeBanner,
  isJumboSlot,
  isJumboVariantKey,
  isTcgplayerProductImage,
  needsOversizeOverlay,
} from './jumbo';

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
  it('reads variantKey on the slot', () => {
    expect(isJumboSlot({ variantKey: 'holo.jumbo' })).toBe(true);
    expect(isJumboSlot({ variantKey: 'holo' })).toBe(false);
  });
});

describe('isTcgplayerProductImage', () => {
  it('matches CDN product URLs for a known product id', () => {
    expect(isTcgplayerProductImage('https://tcgplayer-cdn.tcgplayer.com/product/713269_200w.jpg', 713269)).toBe(true);
    expect(isTcgplayerProductImage('https://tcgplayer-cdn.tcgplayer.com/product/713269_in_1000x1000.jpg', 713269)).toBe(true);
    expect(isTcgplayerProductImage('https://product-images.tcgplayer.com/fit-in/437x437/713269.jpg', 713269)).toBe(true);
    expect(isTcgplayerProductImage('https://tcgplayer-cdn.tcgplayer.com/product/713268_200w.jpg', 713269)).toBe(false);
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
  const jumboWithoutProduct = {
    variantKey: 'holo.jumbo',
    // Mewtwo #104 jumbo — no jumbo listing id, falls back to standard product art (no watermark).
    image: 'https://tcgplayer-cdn.tcgplayer.com/product/713289_200w.jpg',
  };
  const jumboWithWrongProductArt = {
    variantKey: 'holo.jumbo',
    tcgplayerProductId: 713269,
    image: 'https://tcgplayer-cdn.tcgplayer.com/product/713268_200w.jpg',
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

  it('adds an overlay when jumbo art is a non-jumbo photo (Mewtwo case)', () => {
    expect(artHasOversizeBanner(jumboWithoutProduct)).toBe(false);
    expect(needsOversizeOverlay(jumboWithoutProduct)).toBe(true);
    expect(artHasOversizeBanner(jumboWithWrongProductArt)).toBe(false);
    expect(needsOversizeOverlay(jumboWithWrongProductArt)).toBe(true);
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
