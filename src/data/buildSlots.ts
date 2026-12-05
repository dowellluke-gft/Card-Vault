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
  // The three RGB Rare Mew cards go R, G, B (as printed), not alphabetically.
  const rgb = ['R', 'G', 'B'].indexOf(localId);
  if (rgb >= 0) return [2, 'rgb', rgb];
  const m = localId.match(/^([A-Za-z]*)(\d+)([A-Za-z]*)$/);
  if (!m) return [2, localId.toLowerCase(), 0];
  const [, prefix, num, suffix] = m;
  return [prefix ? 1 : 0, (prefix + '|' + suffix).toLowerCase(), parseInt(num, 10)];
}

/** Master-set section: 0 main set, 1 reverse holos, 2 special patterns/foils & jumbo, 3 promos. */
function sectionOf(v: RawVariant, promo: boolean): 0 | 1 | 2 | 3 {
  if (promo) return 3;
  if (v.foil || (v.size && v.size !== 'standard')) return 2;
  if (v.type === 'reverse') return 1;
  return 0;
}

/**
 * @param setWide stamps printed on (nearly) every card of the set — e.g. an anniversary stamp. These are part
 * of the normal printing, so they're ignored rather than treated as promo stamps.
 */
export function buildSlots(card: TdCard, inPromoSet: boolean, setWide: Set<string> = new Set()): Slot[] {
  const variants = reconcileVariants(card).map((v) => (v.stamp?.length ? { ...v, stamp: v.stamp.filter((x) => !setWide.has(x)) } : v));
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
    const promo = inPromoSet || isPromoVariant(v) || /promo/i.test(card.rarity ?? '');
    return {
      key: `${card.id}|${key}`,
      cardId: card.id,
      localId: safeDecode(card.localId),
      name: card.name,
      rarity: card.rarity ?? 'Unknown',
      variantKey: key,
      variantLabel: variantLabel(v),
      image: cardImage(card.image),
      price: picked ? Math.round(picked.price * 100) / 100 : null,
      priceSource: picked ? 'tcgdex' : undefined,
      priceDate: picked ? updated : undefined,
      tcgplayerProductId: picked?.productId ?? v.thirdParty?.tcgplayer,
      promo,
      section: inPromoSet ? sectionOf(v, false) : sectionOf(v, promo),
      sort: variantOrder(v),
      illustrator: card.illustrator,
      category: card.category,
    } satisfies Slot;
  });
}

/**
 * Binder order.
 * - card: numbered cards (each card's variants side by side), then lettered cards, then promos.
 * - section: like many master-set binders — the whole main set, then all reverse holos, then special
 *   patterns, then promos; each section in card-number order.
 */
export function sortSlots(slots: Slot[], isPromoSet: boolean, order: 'card' | 'section' = 'card'): Slot[] {
  const sec = (s: Slot) => s.section ?? (s.promo ? 3 : 0);
  return [...slots].sort((a, b) => {
    // Main set first, then its subsets (Classic Collection, Trainer Gallery…), then promos.
    const rank = (s: Slot) => (isPromoSet && !s.addedFrom && !s.custom ? 0 : s.promo ? 2 : s.subset ? 1 : 0);
    if (order === 'section') {
      const d = sec(a) - sec(b);
      if (d) return d;
      const r = (a.subset ? 1 : 0) - (b.subset ? 1 : 0);
      if (r) return r;
    } else {
      const d = rank(a) - rank(b);
      if (d) return d;
    }
    if (a.subset !== b.subset) return (a.subset ?? '') < (b.subset ?? '') ? -1 : 1;
    // Cards you added by hand go last within their group.
    const ca = a.custom ? 1 : 0, cb = b.custom ? 1 : 0;
    if (ca !== cb) return ca - cb;
    // Hand-kept lists keep their own order.
    if (a.promoGroup && a.promoGroup === b.promoGroup && a.listOrder != null && b.listOrder != null && a.listOrder !== b.listOrder)
      return a.listOrder - b.listOrder;
    // Jumbo promos don't fit a binder pocket, so they go after the regular-size promos of their group.
    const ja = a.promo && isJumbo(a) ? 1 : 0, jb = b.promo && isJumbo(b) ? 1 : 0;
    if (ja !== jb) return ja - jb;
    const [ga, sa, na] = numberSortParts(a.localId);
    const [gb, sb, nb] = numberSortParts(b.localId);
    if (ga !== gb) return ga - gb;
    if (sa !== sb) return sa < sb ? -1 : 1;
    if (na !== nb) return na - nb;
    if (a.cardId !== b.cardId) return a.cardId < b.cardId ? -1 : 1;
    return a.sort - b.sort;
  });
}

function isJumbo(s: Slot) {
  return /(^|\.)jumbo(\.|$)/.test(s.variantKey);
}

/** Some card numbers arrive URL-encoded (e.g. the Unown "?" card as %3F). */
function safeDecode(id: string) {
  try {
    return /%[0-9A-F]{2}/i.test(id) ? decodeURIComponent(id) : id;
  } catch {
    return id;
  }
}
