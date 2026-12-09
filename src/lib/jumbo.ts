// Jumbo / oversized printings: detect them, and decide when art already carries
// TCGplayer's baked-in "OVERSIZE CARD" watermark (so we don't double-banner).

import type { Slot } from '../data/types';

/**
 * MEP (and similar) card ids known to have a jumbo / oversized printing.
 * Sources: Bulbapedia [Jumbo] tags on MEP Black Star Promos, TCGdex `size: jumbo`.
 * Keep in sync when new oversize promos ship.
 */
export const KNOWN_JUMBO_CARD_IDS: ReadonlySet<string> = new Set([
  'mep-011', // Mega Latias ex
  'mep-012', // Mega Lucario ex
  'mep-013', // Mega Venusaur ex
  'mep-025', // Mega Kangaskhan ex
  'mep-034', // Mega Meganium ex
  'mep-035', // Mega Emboar ex
  'mep-036', // Mega Feraligatr ex
  'mep-071', // Mega Zygarde ex
  'mep-081', // Mega Greninja ex
  'mep-099', // Greninja ex (30th box/tin)
  'mep-100', // Sylveon ex (30th box/tin)
  'mep-104', // Mewtwo (30th figure collection oversize)
  'mep-105', // Mew (30th figure collection oversize)
]);

/**
 * TCGplayer product ids whose product photos already include the diagonal
 * OVERSIZE CARD watermark. Only skip the CSS overlay for these images.
 * (Mewtwo #104 / Mew #105 jumbo have no product id yet — they always need the overlay.)
 */
export const WATERMARKED_JUMBO_PRODUCT_IDS: ReadonlySet<number> = new Set([
  657847, // Mega Latias ex jumbo
  663178, // Mega Lucario ex jumbo
  668464, // Mega Venusaur ex jumbo
  668511, // Mega Kangaskhan ex jumbo
  692115, // Mega Meganium ex jumbo
  692116, // Mega Emboar ex jumbo
  692117, // Mega Feraligatr ex jumbo
  696460, // Mega Zygarde ex jumbo
  704880, // Mega Greninja ex jumbo
  713269, // Greninja ex jumbo
  713270, // Sylveon ex jumbo
]);

/** True when this printing is the oversized (jumbo) size. */
export function isJumboVariantKey(variantKey: string): boolean {
  return /(^|\.)jumbo(\.|$)/.test(variantKey);
}

export function isJumboSlot(
  slot: Pick<Slot, 'variantKey'> & Partial<Pick<Slot, 'promoGroup' | 'variantLabel' | 'cardId'>>,
): boolean {
  if (isJumboVariantKey(slot.variantKey)) return true;
  // Binder group for oversize promos (set via jumboGroup on SET_PROMOS).
  if (slot.promoGroup === 'Jumbo promos') return true;
  if (slot.variantLabel && /\b(jumbo|oversized|oversize)\b/i.test(slot.variantLabel)) return true;
  return false;
}

/** Known card that should have a jumbo pocket even if the catalog omits `size: jumbo`. */
export function isKnownJumboCard(cardId: string): boolean {
  return KNOWN_JUMBO_CARD_IDS.has(cardId);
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

/** Best-effort product id embedded in a TCGplayer image URL. */
export function productIdFromImageUrl(url: string | undefined): number | null {
  if (!url) return null;
  const m =
    url.match(/\/product\/(\d+)(?:_|\.)/i) ||
    url.match(/product-images\.tcgplayer\.com\/(?:fit-in\/\d+x\d+\/)?(\d+)\./i);
  return m ? Number(m[1]) : null;
}

/**
 * Art already shows the OVERSIZE CARD watermark — skip the CSS overlay.
 * Only an allowlisted jumbo listing photo counts (standard product photos for the
 * same cardId must still get the overlay — e.g. Mewtwo #104 jumbo).
 */
export function artHasOversizeBanner(
  slot: Pick<Slot, 'variantKey' | 'image' | 'tcgplayerProductId'> &
    Partial<Pick<Slot, 'promoGroup' | 'variantLabel' | 'cardId'>>,
): boolean {
  if (!isJumboSlot(slot) || !slot.image) return false;
  const fromUrl = productIdFromImageUrl(slot.image);
  const id =
    fromUrl != null && isTcgplayerProductImage(slot.image, fromUrl)
      ? fromUrl
      : slot.tcgplayerProductId != null && isTcgplayerProductImage(slot.image, slot.tcgplayerProductId)
        ? slot.tcgplayerProductId
        : null;
  return id != null && WATERMARKED_JUMBO_PRODUCT_IDS.has(id);
}

/** Jumbo printing whose current art lacks the watermark — render our overlay. */
export function needsOversizeOverlay(
  slot: Pick<Slot, 'variantKey' | 'image' | 'tcgplayerProductId'> &
    Partial<Pick<Slot, 'promoGroup' | 'variantLabel' | 'cardId'>>,
): boolean {
  return isJumboSlot(slot) && !artHasOversizeBanner(slot);
}

/**
 * If a known-jumbo card has no `*.jumbo` pocket yet (catalog lag), clone the best
 * standard slot into a jumbo printing so the binder can show the oversize banner.
 */
export function ensureJumboSlot<T extends Slot>(slots: T[]): T[] {
  if (!slots.length) return slots;
  const byCard = new Map<string, T[]>();
  for (const s of slots) {
    const list = byCard.get(s.cardId) ?? [];
    list.push(s);
    byCard.set(s.cardId, list);
  }
  const extra: T[] = [];
  for (const [cardId, list] of byCard) {
    if (!isKnownJumboCard(cardId)) continue;
    if (list.some((s) => isJumboVariantKey(s.variantKey))) continue;
    const base = list.find((s) => !s.placeholder && !s.custom) ?? list[0];
    const type = base.variantKey.split('.')[0] || 'holo';
    const variantKey = `${type}.jumbo`;
    extra.push({
      ...base,
      key: `${cardId}|${variantKey}`,
      variantKey,
      variantLabel: base.variantLabel.includes('Jumbo') ? base.variantLabel : `${base.variantLabel} · Jumbo`,
      // Don't inherit a standard-size product id / watermarked-photo assumption.
      tcgplayerProductId: undefined,
      price: null,
      priceSource: undefined,
      priceDate: undefined,
      marketPrice: undefined,
      section: 2,
      sort: (base.sort ?? 0) + 50,
      promoGroup: base.promoGroup === 'Jumbo promos' ? base.promoGroup : base.promoGroup,
    });
  }
  return extra.length ? [...slots, ...extra] : slots;
}
