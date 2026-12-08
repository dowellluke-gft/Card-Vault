// TCGdex (api.tcgdex.net) — primary source for sets, cards, variants and TCGplayer prices.
import { isJumboVariantKey } from '../lib/jumbo';
import { fetchJson } from './http';
import type { RawVariant, TcgPricing } from './variants';

export const TCGDEX = 'https://api.tcgdex.net/v2/en';

/** Digital-only series — not physical cards, so not part of a binder. */
export const EXCLUDED_SERIES = new Set(['tcgp']);

export interface TdCardCount {
  total: number;
  official: number;
  normal?: number;
  reverse?: number;
  holo?: number;
  firstEd?: number;
}

export interface TdSetBrief {
  id: string;
  name: string;
  logo?: string;
  symbol?: string;
  cardCount: TdCardCount;
}

export interface TdSeries {
  id: string;
  name: string;
  logo?: string;
  releaseDate?: string;
  sets: TdSetBrief[];
}

export interface TdCardBrief {
  id: string;
  localId: string;
  name: string;
  image?: string;
}

export interface TdSet extends TdSetBrief {
  releaseDate?: string;
  serie: { id: string; name: string };
  cards: TdCardBrief[];
  /** Printed set code on the card (SVI, PAL, MEP…). */
  abbreviation?: { official?: string; pokemonTcgOnline?: string };
}

export interface TdCard extends TdCardBrief {
  category?: string;
  illustrator?: string;
  rarity?: string;
  variants?: { normal?: boolean; reverse?: boolean; holo?: boolean; firstEdition?: boolean; wPromo?: boolean };
  variants_detailed?: RawVariant[];
  pricing?: { tcgplayer?: TcgPricing | null };
  set: { id: string; name: string };
}

export const td = {
  seriesList: () => fetchJson<{ id: string; name: string; logo?: string }[]>(`${TCGDEX}/series`),
  series: (id: string) => fetchJson<TdSeries>(`${TCGDEX}/series/${encodeURIComponent(id)}`),
  set: (id: string) => fetchJson<TdSet>(`${TCGDEX}/sets/${encodeURIComponent(id)}`),
  card: (id: string) => fetchJson<TdCard>(`${TCGDEX}/cards/${encodeURIComponent(id)}`),
};

/** Image URL helpers. TCGdex serves `<base>/low.webp` and `<base>/high.webp`. */
export const cardImage = (base: string | undefined, quality: 'low' | 'high' = 'low') =>
  base ? `${base}/${quality}.webp` : undefined;
export const logoImage = (base: string | undefined) => (base ? `${base}.webp` : undefined);

/**
 * Last resort when neither card database has a picture: TCGplayer's product photo for the card
 * (we already know its TCGplayer product from the price data). Replaced by a database picture once one exists.
 */
export const tcgplayerImage = (productId: number | undefined) =>
  productId ? `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_200w.jpg` : undefined;

/**
 * Prefer TCGplayer product photos when we have a product id and no better picture yet.
 * Jumbo listing photos already include the OVERSIZE CARD watermark — prefer those even
 * when a clean (non-watermarked) fallback image was filled earlier, so we don't layer a
 * second banner on top.
 */
export function withTcgplayerImages<T extends { image?: string; tcgplayerProductId?: number; variantKey?: string }>(slots: T[]): T[] {
  for (const s of slots) {
    const jumboPhoto = s.variantKey && isJumboVariantKey(s.variantKey) ? tcgplayerImage(s.tcgplayerProductId) : undefined;
    if (jumboPhoto) s.image = jumboPhoto;
    else if (!s.image) s.image = tcgplayerImage(s.tcgplayerProductId);
  }
  return slots;
}
