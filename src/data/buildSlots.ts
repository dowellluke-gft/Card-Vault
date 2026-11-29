// Converts one TCGdex card into binder slots (one per variant), fixing gaps in variant data
// using the TCGplayer price keys, and choosing the correct market price per variant.
import type { TdCard } from './tcgdex';
import { cardImage } from './tcgdex';
import type { Slot } from './types';
import {
  isFirstEdition,
  isPromoVariant,
  pickPrice,
  variantKey,
  variantLabel,
  variantOrder,
  type RawVariant,
  type TcgPricing,
} from './variants';

const META = new Set(['unit', 'updated']);

/** Price key -> the plain variant it describes. */
const KEY_TO_VARIANT: Record<string, RawVariant> = {
  normal: { type: 'normal' },
  holofoil: { type: 'holo' },
  'reverse-holofoil': { type: 'reverse' },
  '1st-edition-holofoil': { type: 'holo', stamp: ['1st-edition'] },
  '1st-edition-normal': { type: 'normal', stamp: ['1st-edition'] },
};

const isPlain = (v: RawVariant) =>
  !v.foil && !(v.stamp && v.stamp.length) && (!v.size || v.size === 'standard') && (!v.subtype || v.subtype === 'unlimited');

function plainKeyFor(v: RawVariant): string {
  return v.type === 'normal' ? 'normal' : v.type === 'holo' ? 'holofoil' : v.type === 'reverse' ? 'reverse-holofoil' : '';
}

/**
 * Reconcile variant list with the price keys TCGplayer actually lists for this card.
 * - A plain variant whose price key is missing while exactly one other plain key is unclaimed is relabelled
 *   (e.g. XY "EX" cards listed as Normal but sold as Holofoil).
 * - Price keys with no matching variant add that variant (e.g. Sun & Moon reverse holos missing from the list).
 */
export function reconcileVariants(card: TdCard): RawVariant[] {
  const variants: RawVariant[] = card.variants_detailed?.length
    ? card.variants_detailed.map((v) => ({ ...v }))
    : fromFlags(card);
  const cardPricing = card.pricing?.tcgplayer ?? undefined;
  // When TCGdex priced each variant itself, its variant list is reliable — keep it as is.
  const hasOwnPrices = variants.some((v) => v.pricing?.tcgplayer && Object.keys(v.pricing.tcgplayer).some((k) => !META.has(k)));
  if (!cardPricing || hasOwnPrices) return dedupe(variants);
  // Only modern-style keys are reconciled; vintage 1st-edition keys are handled by pickPrice.
  const modern: string[] = Object.keys(cardPricing).filter((k) => k === 'normal' || k === 'holofoil' || k === 'reverse-holofoil');
  if (!modern.length) return dedupe(variants);
  const plain = variants.filter(isPlain);
  const claimed = new Set(plain.map(plainKeyFor));
  const unclaimed = modern.filter((k) => !claimed.has(k));
  const orphans = plain.filter((v) => !modern.includes(plainKeyFor(v)));
  // Relabel a single mislabelled printing (prefer a non-reverse target).
  if (orphans.length === 1 && unclaimed.length) {
    const target = unclaimed.find((k) => k !== 'reverse-holofoil') ?? unclaimed[0];
    claimed.delete(plainKeyFor(orphans[0]));
    orphans[0].type = KEY_TO_VARIANT[target].type;
    claimed.add(target);
  }
  for (const k of modern) {
    if (!claimed.has(k)) {
      variants.push({ ...KEY_TO_VARIANT[k] });
      claimed.add(k);
    }
  }
  return dedupe(variants);
}

function dedupe(variants: RawVariant[]): RawVariant[] {
  // De-duplicate identical keys.
  const seen = new Set<string>();
  variants = variants.filter((v) => {
    const k = variantKey(v);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return variants;
}

function fromFlags(card: TdCard): RawVariant[] {
  const f = card.variants ?? {};
  const out: RawVariant[] = [];
  if (f.firstEdition) out.push({ type: f.holo ? 'holo' : 'normal', stamp: ['1st-edition'] });
  if (f.normal) out.push({ type: 'normal' });
  if (f.holo) out.push({ type: 'holo' });
  if (f.reverse) out.push({ type: 'reverse' });
  if (f.wPromo) out.push({ type: 'holo', stamp: ['w-promo'] });
  if (!out.length) out.push({ type: 'normal' });
  return out;
}

/** Natural sort weight for a card number like "4", "004", "TG05", "SWSH050", "H12". */
export function numberSortParts(localId: string): [number, string, number] {
  const m = localId.match(/^([A-Za-z]*)(\d+)([A-Za-z]*)$/);
  if (!m) return [2, localId.toLowerCase(), 0];
  const [, prefix, num, suffix] = m;
  return [prefix ? 1 : 0, (prefix + '|' + suffix).toLowerCase(), parseInt(num, 10)];
}

export function buildSlots(card: TdCard, inPromoSet: boolean): Slot[] {
  const variants = reconcileVariants(card);
  const cardPricing = card.pricing?.tcgplayer ?? undefined;
  const single = variants.length === 1;
  return variants.map((v) => {
    const own = v.pricing?.tcgplayer;
    const ownHasKeys = own && Object.keys(own).some((k) => !META.has(k));
    // Use the variant's own price data; fall back to the card-level data only for plain printings
    // (never for stamped promos, special foils or Shadowless etc., which TCGplayer prices separately).
    // 1st Edition printings may use the card-level price, but only via an explicit "1st-edition" price key.
    const first = isFirstEdition(v);
    const special =
      !!v.foil || isPromoVariant(v) || (!first && !!v.subtype && v.subtype !== 'unlimited') || (!!v.size && v.size !== 'standard');
    let picked = ownHasKeys ? pickPrice(v, own, single || !!v.foil) : null;
    let updated = ownHasKeys ? own?.updated : undefined;
    if (!picked && !special && cardPricing) {
      picked = pickPrice(v, cardPricing as TcgPricing, single && !first);
      if (picked && first && !picked.key.startsWith('1st-edition')) picked = null;
      updated = cardPricing.updated as string | undefined;
    }
    const key = variantKey(v);
    return {
      key: `${card.id}|${key}`,
      cardId: card.id,
      localId: card.localId,
      name: card.name,
      rarity: card.rarity ?? 'Unknown',
      variantKey: key,
      variantLabel: variantLabel(v),
      image: cardImage(card.image),
      price: picked ? Math.round(picked.price * 100) / 100 : null,
      priceSource: picked ? 'tcgdex' : undefined,
      priceDate: picked ? updated : undefined,
      tcgplayerProductId: picked?.productId ?? v.thirdParty?.tcgplayer,
      promo: inPromoSet || isPromoVariant(v) || /promo/i.test(card.rarity ?? ''),
      sort: variantOrder(v),
      illustrator: card.illustrator,
      category: card.category,
    } satisfies Slot;
  });
}

/** Order: numbered cards (by number, then variant), then lettered subsets, then promo printings. */
export function sortSlots(slots: Slot[], isPromoSet: boolean): Slot[] {
  return [...slots].sort((a, b) => {
    const pa = isPromoSet ? 0 : a.promo ? 1 : 0;
    const pb = isPromoSet ? 0 : b.promo ? 1 : 0;
    if (pa !== pb) return pa - pb;
    const [ga, sa, na] = numberSortParts(a.localId);
    const [gb, sb, nb] = numberSortParts(b.localId);
    if (ga !== gb) return ga - gb;
    if (sa !== sb) return sa < sb ? -1 : 1;
    if (na !== nb) return na - nb;
    if (a.cardId !== b.cardId) return a.cardId < b.cardId ? -1 : 1;
    return a.sort - b.sort;
  });
}

