// Shared shapes for card data (what we download), independent of the API used.

export interface SeriesSummary {
  id: string;
  name: string;
  logo?: string;
  /** Position in chronological order (0 = oldest). */
  order: number;
}

export interface SetSummary {
  id: string;
  name: string;
  seriesId: string;
  seriesName: string;
  /** Chronological position across all sets. */
  order: number;
  logo?: string;
  symbol?: string;
  total: number;
  official: number;
  releaseDate?: string;
  /** Standalone promo series (Black Star Promos etc.). */
  isPromoSet: boolean;
}

export interface Catalog {
  fetchedAt: number;
  series: SeriesSummary[];
  sets: SetSummary[];
}

/** One pocket in the binder: a specific card in a specific variant. */
export interface Slot {
  /** Stable id: `${cardId}|${variantKey}` — this is what ownership is keyed by. */
  key: string;
  cardId: string;
  localId: string;
  name: string;
  rarity: string;
  variantKey: string;
  variantLabel: string;
  image?: string;
  /** TCGplayer market price in USD, or null when unknown. */
  price: number | null;
  priceSource?: 'tcgdex' | 'pokemontcg';
  priceDate?: string;
  tcgplayerProductId?: number;
  /** A promo version that belongs with this set (e.g. stamped promo), or any card in a promo set. */
  promo: boolean;
  sort: number;
  illustrator?: string;
  category?: string;
}

export interface SetData {
  id: string;
  name: string;
  seriesName: string;
  releaseDate?: string;
  logo?: string;
  total: number;
  official: number;
  isPromoSet: boolean;
  slots: Slot[];
  cardsFetchedAt: number;
  pricesFetchedAt: number;
  /** Most recent "price last updated" date reported by TCGplayer data. */
  pricesUpdatedAt?: string;
  /** Cards whose details couldn't be downloaded last time (shown with basic info only). */
  incompleteCards?: number;
  incompleteIds?: string[];
  schema: number;
}
