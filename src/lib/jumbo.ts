// Jumbo / oversized printings: detect them, and decide when art already carries
// TCGplayer's baked-in "OVERSIZE CARD" watermark (so we don't double-banner).

import type { Slot } from '../data/types';

/** True when this printing is the oversized (jumbo) size. */
export function isJumboVariantKey(variantKey: string): boolean {
  return /(^|\.)jumbo(\.|$)/.test(variantKey);
}

export function isJumboSlot(slot: Pick<Slot, 'variantKey'>): boolean {
  return isJumboVariantKey(slot.variantKey);
}

/**
 * TCGplayer's product photos for jumbo listings include a diagonal gray
 * "OVERSIZE CARD" watermark. Other sources (TCGdex, pokemontcg.io, standard
 * product photos) do not.
 */
export function isTcgplayerProductImage(url: string | undefined, productId?: number | null): boolean {
  if (!url) return false;
  if (productId != null) {
    const id = String(productId);
    return (
      url.includes(`/product/${id}_`) ||
      url.includes(`/product/${id}.`) ||
      // product-images.tcgplayer.com/fit-in/437x437/<id>.jpg
      new RegExp(`[/=]${id}(?:_\\d+w)?\\.(?:jpg|png|webp)(?:\\?|$)`, 'i').test(url)
    );
  }
  return /tcgplayer-cdn\.tcgplayer\.com\/product\/\d+/i.test(url) || /product-images\.tcgplayer\.com/i.test(url);
}

/**
 * Art already shows the OVERSIZE CARD watermark — skip the CSS overlay.
 * Only the jumbo listing's own TCGplayer product photo has the watermark; standard
 * product photos / TCGdex / pokemontcg art for the same cardId do not.
 */
export function artHasOversizeBanner(slot: Pick<Slot, 'variantKey' | 'image' | 'tcgplayerProductId'>): boolean {
  if (!isJumboSlot(slot) || slot.tcgplayerProductId == null || !slot.image) return false;
  return isTcgplayerProductImage(slot.image, slot.tcgplayerProductId);
}

/** Jumbo printing whose current art lacks the watermark — render our overlay. */
export function needsOversizeOverlay(slot: Pick<Slot, 'variantKey' | 'image' | 'tcgplayerProductId'>): boolean {
  return isJumboSlot(slot) && !artHasOversizeBanner(slot);
}
