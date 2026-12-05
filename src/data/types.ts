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
  priceSource?: 'tcgdex' | 'tcgplayer' | 'pokemontcg' | 'mine';
  /** The market price, kept when you've set your own price. */
  marketPrice?: number | null;
  priceDate?: string;
  tcgplayerProductId?: number;
  /** A promo version that belongs with this set (e.g. stamped promo), or any card in a promo set. */
  promo: boolean;
  /** Master-set section: 0 main set, 1 reverse holos, 2 special patterns/foils, 3 promos. */
  section?: 0 | 1 | 2 | 3;
  sort: number;
  illustrator?: string;
  category?: string;
  /** Set this card was pulled in from (promos / other sets you added to this binder). */
  addedFrom?: string;
  /** A card you typed in yourself because it isn't in the card database. */
  custom?: boolean;
  /** How this promo is obtained (for promos attached to a set). */
  promoSource?: string;
  /** Which promo list it belongs to (a reorderable group at the back of the binder). */
  promoGroup?: string;
  /** The card database doesn't have this card yet — number and name only, no picture or price. */
  placeholder?: boolean;
  /** A printing the database hasn't listed yet but every similar card in the set has (e.g. a reverse holo). */
  inferred?: boolean;
  /** Position in a hand-kept list (promos / guide sections): these groups keep the list's order. */
  listOrder?: number;
  /** Subset this card belongs to (e.g. Classic Collection, Trainer Gallery), shown after the main numbered cards. */
  subset?: string;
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
  /** Subsets merged into this binder. */
  subsets?: { name: string; count: number; optional?: boolean }[];
  slots: Slot[];
  cardsFetchedAt: number;
  pricesFetchedAt: number;
  /** Most recent "price last updated" date reported by TCGplayer data. */
  pricesUpdatedAt?: string;
  /** Cards whose details couldn't be downloaded last time (shown with basic info only). */
  incompleteCards?: number;
  incompleteIds?: string[];
  /** Stamps printed on (nearly) every card of the set — part of the normal print, not a promo. */
  setWideStamps?: string[];
  schema: number;
}
