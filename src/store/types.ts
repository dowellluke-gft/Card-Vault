import type { Slot } from '../data/types';
import type { ActivityEntry } from './activity';

// Your collection — everything you enter. Stored on this device and exported/imported as a backup.

export type Condition = 'NM' | 'LP' | 'MP' | 'HP';
export const CONDITIONS: Condition[] = ['NM', 'LP', 'MP', 'HP'];
export const CONDITION_NAMES: Record<Condition, string> = {
  NM: 'Near Mint',
  LP: 'Lightly Played',
  MP: 'Moderately Played',
  HP: 'Heavily Played',
};

export type Layout = '2x2' | '3x3' | '4x3' | '4x4';
export const LAYOUTS: Layout[] = ['2x2', '3x3', '4x3', '4x4'];
export const MAX_COPIES = 10;

export interface CopyInfo {
  id: string;
  name: string;
}

export interface OwnedEntry {
  /** Condition for this copy's card (optional). */
  c?: Condition;
}

export interface SetCollection {
  copies: CopyInfo[];
  /** copyId -> slotKey -> entry. Presence means "owned in that copy". */
  owned: Record<string, Record<string, OwnedEntry>>;
  /** slotKey -> number of spare cards beyond your copies. */
  extras: Record<string, number>;
  /** Cards you added to this binder: promos from other sets, or cards typed in by hand. */
  added?: Slot[];
  /** Your order for the groups at the back of the binder (subsets, promo lists, cards you added). */
  groupOrder?: string[];
  /** Which revision of a guide layout (see GUIDE_LAYOUT_REV) this set's section order was last reset to. */
  guideRev?: number;
  /** Which back-of-binder groups are in the binder (group id -> shown). Unset = the group's default. */
  groupVisibility?: Record<string, boolean>;
  /** Your own price for a card (slot key -> USD), used instead of the market price. */
  myPrices?: Record<string, number>;
  /** Sealed products you own: TCGplayer product id -> quantity. */
  sealed?: Record<string, number>;
  /** Sealed products you added yourself (not in TCGplayer's list for this set). */
  sealedCustom?: CustomSealed[];
  /**
   * Slot keys hidden from the shopping list without owning them (rare: dismiss after
   * every copy already owns the card, or a stale line). Owning a slot removes it from
   * the list naturally — no flag needed for a normal purchase.
   */
  shoppingDismissed?: Record<string, true>;
  /**
   * Optional binder shell color for this set (#rrggbb). Additive — older clients ignore it;
   * unset keeps the default navy leather look.
   */
  binderColor?: string;
  updatedAt: number;
}

export interface CustomSealed {
  id: string;
  name: string;
  /** Your market value per item, or null if unknown. */
  price: number | null;
  qty: number;
}

export interface Expense {
  id: string;
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  note?: string;
  /** Set it was entered under, or null for general (home screen). */
  setId: string | null;
}

export interface Snapshot {
  /** epoch ms */
  at: number;
  setId: string;
  valueOwned: number;
  completeValue: number;
  costToComplete: number;
  ownedCount: number;
  totalCount: number;
  /** Market value of your sealed products for this set at the time. */
  sealedValue?: number;
}

export type BinderOrder = 'card' | 'section';

export interface Settings {
  layout: Layout;
  /** card = each card's variants side by side; section = main set, then reverse holos, patterns, promos. */
  order: BinderOrder;
}

export interface CollectionState {
  /**
   * Persisted document version. Stays at 1 for additive optional fields (activity,
   * shoppingDismissed, deletedExpenseIds, bulk, …) so older clients keep loading; bump only
   * for breaking shape changes that need a real migration.
   */
  schema: 1;
  sets: Record<string, SetCollection>;
  expenses: Expense[];
  snapshots: Snapshot[];
  settings: Settings;
  /** Expenses you deleted (so syncing with another device doesn't bring them back). */
  deletedExpenseIds?: string[];
  /** Purchase / place-in-binder activity log (syncs with the collection JSON). */
  activity?: ActivityEntry[];
  /**
   * Spare cards that are not filling a binder copy. Additive optional field on the
   * same collection JSON that already syncs — no separate table. Photos are not stored here.
   */
  bulk?: BulkEntry[];
  /** Bulk rows removed, so another device does not put them back. */
  deletedBulkIds?: string[];
  /**
   * When this device last ran the idempotent activity backfill (epoch ms).
   * Additive optional field — schema stays 1. Other devices still safe: backfill
   * ids are deterministic (`bf:…`) so merge unions without duplicates.
   */
  activityBackfilledAt?: number;
  updatedAt: number;
}

/** One printing kept in Bulk (quantity of spare physical cards). */
export interface BulkEntry {
  id: string;
  setId: string;
  setName: string;
  slotKey: string;
  cardId: string;
  cardName: string;
  localId: string;
  variantLabel: string;
  rarity?: string;
  /** Catalog artwork URL. The physical photo lives in IndexedDB, not here. */
  image?: string;
  price?: number | null;
  qty: number;
  /** When the first copy of this printing was added. */
  addedAt: number;
  updatedAt: number;
  /** Optional condition note. */
  conditionNote?: string;
}

export const emptyCollection = (): CollectionState => ({
  schema: 1,
  sets: {},
  expenses: [],
  snapshots: [],
  settings: { layout: '3x3', order: 'card' },
  activity: [],
  updatedAt: Date.now(),
});
