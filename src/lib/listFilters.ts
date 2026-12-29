/**
 * Shared multi-select list filters for Shopping and Activity.
 * Empty selection on a dimension = no restriction.
 * Within a dimension values OR; across dimensions AND.
 */
import type { Slot } from '../data/types';
import { numberSortParts } from '../data/buildSlots';
import { MAIN_GROUP, groupLabel, groupOf } from '../store/binderSlots';

/** Broad printing types (not binder groups). */
export const VARIANT_KINDS = [
  ['normal', 'Normal'],
  ['holo', 'Holo'],
  ['reverse', 'Reverse holo'],
  ['pattern', 'Special patterns & foils (Poké Ball, Master Ball, Cosmos…)'],
  ['first', '1st Edition'],
  ['promo', 'Promos & stamped'],
] as const;

export type VariantKind = (typeof VARIANT_KINDS)[number][0];

export function variantKind(s: Slot): VariantKind {
  const parts = s.variantKey.split('.');
  if (s.promo || s.promoGroup || s.custom) return 'promo';
  if (parts.some((p) => p.startsWith('1st-edition'))) return 'first';
  if (parts.length > 1 && !(parts.length === 2 && parts[1] === 'unlimited')) return 'pattern';
  if (parts[0] === 'reverse') return 'reverse';
  if (parts[0] === 'holo') return 'holo';
  return 'normal';
}

export const VARIANT_KIND_LABEL: Record<VariantKind, string> = Object.fromEntries(VARIANT_KINDS) as Record<VariantKind, string>;

/** Rough rarity ladder (lowest → highest). Unknown rarities sort by name in the middle. */
export const RARITY_RANK = [
  'common', 'uncommon', 'rare', 'rare holo', 'holo rare', 'promo', 'double rare', 'rare holo ex', 'rare holo gx', 'rare holo v',
  'ultra rare', 'illustration rare', 'shiny rare', 'ace spec rare', 'rgb rare', 'shiny ultra rare', 'special illustration rare',
  'secret rare', 'rare rainbow', 'hyper rare', 'mega hyper rare', 'futuristic rare', 'gold rare',
];

export function rarityRank(r: string): number {
  const i = RARITY_RANK.indexOf(r.toLowerCase());
  return i < 0 ? 4.5 : i;
}

export function sortRarities(rarities: string[]): string[] {
  return [...rarities].sort((a, b) => rarityRank(a) - rarityRank(b) || a.localeCompare(b));
}

/** Binder group id for a slot (main / subset / promo list / …). */
export function slotGroupId(s: Slot, isPromoSet = false): string {
  return groupOf(s, isPromoSet);
}

export function slotGroupLabel(groupId: string): string {
  if (groupId === MAIN_GROUP) return 'Main set';
  return groupLabel(groupId);
}

/** Sentinel stored on a single summary chip when every option in a dimension is selected. */
export const ALL_SENTINEL = '__all__';

/**
 * Persisted Clear marker. Distinguishes “user cleared” from legacy/uninitialized `[]`,
 * which defaults to All once options are known (see `syncMultiSelection`).
 */
export const CLEARED_SENTINEL = '__cleared__';

/** True when the user explicitly cleared this dimension. */
export function isCleared(selected: readonly string[]): boolean {
  return selected.length === 1 && selected[0] === CLEARED_SENTINEL;
}

/** True when the dimension imposes no restriction (Clear, or empty before sync). */
export function isUnrestricted(selected: readonly string[]): boolean {
  return selected.length === 0 || isCleared(selected);
}

/** True when every available option is selected (explicit All). */
export function isAllSelected(selected: readonly string[], options: readonly string[]): boolean {
  return options.length > 0 && options.every((o) => selected.includes(o));
}

/**
 * OR match within a dimension.
 * Clear / empty = no restriction. Explicit All (every option selected) = no restriction.
 * Otherwise the value must be in `selected`.
 */
export function matchesMulti(
  selected: readonly string[],
  value: string | undefined | null,
  options?: readonly string[],
): boolean {
  if (isUnrestricted(selected)) return true;
  if (options && isAllSelected(selected, options)) return true;
  if (value == null || value === '') return false;
  return selected.includes(value);
}

/** OR match when an item can belong to several values (e.g. activity kinds). */
export function matchesMultiAny(
  selected: readonly string[],
  values: readonly (string | undefined | null)[],
  options?: readonly string[],
): boolean {
  if (isUnrestricted(selected)) return true;
  if (options && isAllSelected(selected, options)) return true;
  return values.some((v) => v != null && v !== '' && selected.includes(v));
}

export function toggleMulti(selected: readonly string[], value: string): string[] {
  if (isCleared(selected) || selected.length === 0) return [value];
  if (selected.includes(value)) {
    const next = selected.filter((v) => v !== value);
    // Last checkbox off → explicit Clear (not uninitialized empty).
    return next.length ? next : clearMulti();
  }
  return [...selected, value];
}

/** Clear = deselect everything (no restriction). */
export function clearMulti(): string[] {
  return [CLEARED_SENTINEL];
}

/** All = select every available value (checkboxes all on). */
export function selectAllMulti(options: readonly string[]): string[] {
  return [...options];
}

/** Drop values that are no longer available; keep explicit All / Clear / partial as-is. */
export function pruneMulti(selected: readonly string[], options: readonly string[]): string[] {
  if (isCleared(selected)) return [CLEARED_SENTINEL];
  if (!selected.length) return [];
  return selected.filter((s) => options.includes(s));
}

/**
 * Keep a multi-select dimension aligned with available options.
 *
 * - Empty selection (fresh load / legacy session) → All once options exist.
 * - Explicit Clear (`CLEARED_SENTINEL`) stays cleared.
 * - Partial / All: prune removed values; newly appeared options default to selected
 *   without re-checking values the user already deselected.
 */
export function syncMultiSelection(
  selected: readonly string[],
  options: readonly string[],
  previousOptions: readonly string[],
): string[] {
  if (!options.length) return isCleared(selected) ? [CLEARED_SENTINEL] : [];

  if (isCleared(selected)) return [CLEARED_SENTINEL];

  // Uninitialized / legacy empty always becomes All (safe under Strict Mode double-effects).
  if (selected.length === 0) return selectAllMulti(options);

  const pruned = selected.filter((s) => options.includes(s));
  if (previousOptions.length === 0) return pruned;

  const added = options.filter((o) => !previousOptions.includes(o) && !pruned.includes(o));
  return added.length ? [...pruned, ...added] : pruned;
}

export interface ShoppingFilterState {
  sets: string[];
  copies: string[];
  rarities: string[];
  kinds: string[];
  groups: string[];
  maxPrice: string;
  q: string;
  sort: string;
}

/** Cleared multi-selects (unrestricted). Prefer `defaultShoppingFilters` for Reset / first paint. */
export const EMPTY_SHOPPING_FILTERS: ShoppingFilterState = {
  sets: [],
  copies: [],
  rarities: [],
  kinds: [],
  groups: [],
  maxPrice: '',
  q: '',
  sort: 'set',
};

/**
 * Session fields that may persist across remounts.
 * Multi-select dimensions are intentionally omitted: every mount starts empty → sync selects All,
 * so stale partials / `__cleared__` from an older visit cannot narrow the list on load.
 */
export type PersistedShoppingFilterFields = Pick<ShoppingFilterState, 'maxPrice' | 'q' | 'sort'>;

/** Rehydrate shopping filters for a fresh mount (multi-selects always start empty → All). */
export function shoppingFiltersFromSession(
  saved: Partial<ShoppingFilterState> | null | undefined,
): ShoppingFilterState {
  return {
    ...EMPTY_SHOPPING_FILTERS,
    maxPrice: typeof saved?.maxPrice === 'string' ? saved.maxPrice : '',
    q: typeof saved?.q === 'string' ? saved.q : '',
    sort: typeof saved?.sort === 'string' && saved.sort ? saved.sort : 'set',
  };
}

/** What we write back to sessionStorage — never multi-select arrays. */
export function shoppingFiltersForSession(filters: ShoppingFilterState): PersistedShoppingFilterFields {
  return { maxPrice: filters.maxPrice, q: filters.q, sort: filters.sort };
}

/**
 * Reset / All: every multi-select dimension selects the full universe of options,
 * search + max price cleared. Pass the unfiltered option catalog (not facet-narrowed lists).
 */
export function resetShoppingFilters(
  universe: ShoppingChipOptions,
  sort: string = 'set',
): ShoppingFilterState {
  return defaultShoppingFilters(universe, sort);
}

export interface ActivityFilterState {
  sets: string[];
  copies: string[];
  kinds: string[];
  /** Coarse kind groups (binder / purchases / spares / …). */
  groups: string[];
  rarities: string[];
  /** empty | live | backfilled */
  origin: string;
  q: string;
  sort: string;
  fromDate: string;
  toDate: string;
}

export const EMPTY_ACTIVITY_FILTERS: ActivityFilterState = {
  sets: [],
  copies: [],
  kinds: [],
  groups: [],
  rarities: [],
  origin: '',
  q: '',
  sort: 'newest',
  fromDate: '',
  toDate: '',
};

export interface FilterableSlotLine {
  setId: string;
  slot: Slot;
  /** Copy names that still need this card (after copy filter applied to qty). */
  copies: string[];
  qty: number;
  isPromoSet?: boolean;
}

/** Apply characteristic filters (rarity / kind / group / search / max price). Copy+set are usually applied when building lines. */
export function filterShoppingLines<T extends FilterableSlotLine>(
  lines: T[],
  filters: Pick<ShoppingFilterState, 'rarities' | 'kinds' | 'groups' | 'q' | 'maxPrice'>,
  options?: Partial<Pick<ShoppingChipOptions, 'rarities' | 'kinds' | 'groups'>>,
): T[] {
  const needle = filters.q.trim().toLowerCase().replace(/^#/, '');
  const cap = Number(filters.maxPrice);
  return lines.filter((l) => {
    if (!matchesMulti(filters.rarities, l.slot.rarity, options?.rarities)) return false;
    if (!matchesMulti(filters.kinds, variantKind(l.slot), options?.kinds)) return false;
    if (!matchesMulti(filters.groups, slotGroupId(l.slot, !!l.isPromoSet), options?.groups)) return false;
    if (filters.maxPrice && cap > 0 && (l.slot.price == null || l.slot.price > cap)) return false;
    if (needle) {
      const name = l.slot.name.toLowerCase();
      const num = l.slot.localId.toLowerCase().replace(/^0+(?=\d)/, '');
      const want = needle.replace(/^0+(?=\d)/, '');
      if (!name.includes(needle) && num !== want) return false;
    }
    return true;
  });
}

export function shoppingTotals(lines: readonly { qty: number; slot: { price: number | null } }[]): {
  totalQty: number;
  total: number;
  unpriced: number;
} {
  let totalQty = 0;
  let total = 0;
  let unpriced = 0;
  for (const l of lines) {
    totalQty += l.qty;
    total += l.qty * (l.slot.price ?? 0);
    if (l.slot.price == null) unpriced += 1;
  }
  return { totalQty, total, unpriced };
}

/**
 * Restrict needing-copies to the selected copy names.
 * Empty or explicit All (every available copy) = no restriction.
 */
export function filterCopiesNeeding<T extends { name: string }>(
  need: T[],
  copyNames: readonly string[],
  availableCopyNames?: readonly string[],
): T[] {
  if (isUnrestricted(copyNames)) return need;
  if (availableCopyNames && isAllSelected(copyNames, availableCopyNames)) return need;
  return need.filter((c) => copyNames.includes(c.name));
}

export interface ActiveChip {
  key: string;
  dimension: string;
  value: string;
  label: string;
}

/** Chips for one multi-select dimension: one "All …" chip when fully selected, else one per value. */
export function chipsForDimension(
  dimension: string,
  selected: readonly string[],
  options: readonly string[],
  labelFor: (value: string) => string,
  allLabel: string,
): ActiveChip[] {
  if (isUnrestricted(selected)) return [];
  if (isAllSelected(selected, options)) {
    return [{ key: `${dimension}:all`, dimension, value: ALL_SENTINEL, label: allLabel }];
  }
  return selected.map((value) => ({
    key: `${dimension}:${value}`,
    dimension,
    value,
    label: labelFor(value),
  }));
}

export interface ShoppingChipOptions {
  sets: readonly string[];
  copies: readonly string[];
  rarities: readonly string[];
  kinds: readonly string[];
  groups: readonly string[];
}

/** Every multi-select dimension fully selected (visible All); search/price cleared. */
export function defaultShoppingFilters(
  options: ShoppingChipOptions,
  sort: string = 'set',
): ShoppingFilterState {
  return {
    sets: selectAllMulti(options.sets),
    copies: selectAllMulti(options.copies),
    rarities: selectAllMulti(options.rarities),
    kinds: selectAllMulti(options.kinds),
    groups: selectAllMulti(options.groups),
    maxPrice: '',
    q: '',
    sort,
  };
}

/**
 * Chips for shopping: only narrowed (partial) selections count as active filters.
 * Explicit All is the default — no chip — so Reset clears the chip bar and the count
 * reflects the full list. (Activity still uses `chipsForDimension` All chips.)
 */
function shoppingDimensionChips(
  dimension: string,
  selected: readonly string[],
  options: readonly string[],
  labelFor: (value: string) => string,
): ActiveChip[] {
  if (isUnrestricted(selected) || isAllSelected(selected, options)) return [];
  return selected.map((value) => ({
    key: `${dimension}:${value}`,
    dimension,
    value,
    label: labelFor(value),
  }));
}

export function shoppingActiveChips(
  filters: ShoppingFilterState,
  labels: {
    setName: (id: string) => string;
    kindLabel?: (k: string) => string;
    groupLabel?: (g: string) => string;
  },
  options: ShoppingChipOptions,
): ActiveChip[] {
  const chips: ActiveChip[] = [
    ...shoppingDimensionChips('sets', filters.sets, options.sets, labels.setName),
    ...shoppingDimensionChips('copies', filters.copies, options.copies, (n) => n),
    ...shoppingDimensionChips('rarities', filters.rarities, options.rarities, (r) => r),
    ...shoppingDimensionChips(
      'kinds',
      filters.kinds,
      options.kinds,
      (k) => labels.kindLabel?.(k) ?? VARIANT_KIND_LABEL[k as VariantKind] ?? k,
    ),
    ...shoppingDimensionChips(
      'groups',
      filters.groups,
      options.groups,
      (g) => labels.groupLabel?.(g) ?? slotGroupLabel(g),
    ),
  ];
  if (filters.maxPrice.trim()) {
    chips.push({ key: 'maxPrice', dimension: 'maxPrice', value: filters.maxPrice, label: `≤ $${filters.maxPrice}` });
  }
  if (filters.q.trim()) {
    chips.push({ key: 'q', dimension: 'q', value: filters.q, label: `“${filters.q.trim()}”` });
  }
  return chips;
}

export function removeShoppingChip(filters: ShoppingFilterState, chip: ActiveChip): ShoppingFilterState {
  if (chip.dimension === 'maxPrice') return { ...filters, maxPrice: '' };
  if (chip.dimension === 'q') return { ...filters, q: '' };
  const key = chip.dimension as 'sets' | 'copies' | 'rarities' | 'kinds' | 'groups';
  const list = filters[key];
  if (!Array.isArray(list)) return filters;
  // Tapping the compact "All …" chip clears the dimension (back to unrestricted).
  if (chip.value === ALL_SENTINEL) return { ...filters, [key]: clearMulti() };
  const next = list.filter((v) => v !== chip.value);
  return { ...filters, [key]: next.length ? next : clearMulti() };
}

export interface ActivityChipOptions {
  sets: readonly string[];
  copies: readonly string[];
  kinds: readonly string[];
  groups: readonly string[];
  rarities: readonly string[];
}

export function activityActiveChips(
  filters: ActivityFilterState,
  labels: {
    setName: (id: string) => string;
    kindLabel: (k: string) => string;
    groupLabel?: (g: string) => string;
  },
  options: ActivityChipOptions,
): ActiveChip[] {
  const chips: ActiveChip[] = [
    ...chipsForDimension('sets', filters.sets, options.sets, labels.setName, 'All sets'),
    ...chipsForDimension('copies', filters.copies, options.copies, (n) => n, 'All copies'),
    ...chipsForDimension('groups', filters.groups, options.groups, (g) => labels.groupLabel?.(g) ?? g, 'All groups'),
    ...chipsForDimension('kinds', filters.kinds, options.kinds, labels.kindLabel, 'All types'),
    ...chipsForDimension('rarities', filters.rarities, options.rarities, (r) => r, 'All rarities'),
  ];
  if (filters.origin === 'live') chips.push({ key: 'origin', dimension: 'origin', value: 'live', label: 'Live only' });
  if (filters.origin === 'backfilled') chips.push({ key: 'origin', dimension: 'origin', value: 'backfilled', label: 'Backfilled only' });
  if (filters.fromDate) chips.push({ key: 'fromDate', dimension: 'fromDate', value: filters.fromDate, label: `From ${filters.fromDate}` });
  if (filters.toDate) chips.push({ key: 'toDate', dimension: 'toDate', value: filters.toDate, label: `To ${filters.toDate}` });
  if (filters.q.trim()) chips.push({ key: 'q', dimension: 'q', value: filters.q, label: `“${filters.q.trim()}”` });
  return chips;
}

export function removeActivityChip(filters: ActivityFilterState, chip: ActiveChip): ActivityFilterState {
  if (chip.dimension === 'fromDate') return { ...filters, fromDate: '' };
  if (chip.dimension === 'toDate') return { ...filters, toDate: '' };
  if (chip.dimension === 'q') return { ...filters, q: '' };
  if (chip.dimension === 'origin') return { ...filters, origin: '' };
  const key = chip.dimension as 'sets' | 'copies' | 'kinds' | 'groups' | 'rarities';
  const list = filters[key];
  if (!Array.isArray(list)) return filters;
  if (chip.value === ALL_SENTINEL) return { ...filters, [key]: clearMulti() };
  const next = list.filter((v) => v !== chip.value);
  return { ...filters, [key]: next.length ? next : clearMulti() };
}

export function matchesDateRange(at: number, fromDate: string, toDate: string, undated = false): boolean {
  // Undated/"before tracking" rows only show when no date bounds are set.
  if (undated || at <= 0) return !fromDate && !toDate;
  const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : 0;
  const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : Infinity;
  return at >= fromMs && at <= toMs;
}

/* ---------- Shopping list column sort ---------- */

/** Default / binder set order (no column active). */
export const SHOPPING_SORT_DEFAULT = 'set';

/** Sortable table columns (Running total reuses `line`; Actions is not sortable). */
export type ShoppingSortColumn = 'card' | 'set' | 'variant' | 'qty' | 'price' | 'line';

export type ShoppingSortDir = 'asc' | 'desc';

export type ShoppingSortKey =
  | typeof SHOPPING_SORT_DEFAULT
  | `${ShoppingSortColumn}-asc`
  | `${ShoppingSortColumn}-desc`
  /** Legacy session values — still sorted; headers treat them as inactive / mapped. */
  | 'expensive'
  | 'cheap'
  | 'rarity'
  | 'name'
  | 'number'
  | 'qty';

export interface ShoppingSortState {
  column: ShoppingSortColumn | 'default' | 'rarity' | 'name';
  dir: ShoppingSortDir;
  /** Canonical key written back to session filters. */
  key: string;
}

/** Dropdown + header-synced options (excludes Actions; Running total = line total). */
export const SHOPPING_SORT_OPTIONS: { value: string; label: string }[] = [
  { value: SHOPPING_SORT_DEFAULT, label: 'Set order' },
  { value: 'card-asc', label: 'Card number (low–high)' },
  { value: 'card-desc', label: 'Card number (high–low)' },
  { value: 'set-asc', label: 'Set name (A–Z)' },
  { value: 'set-desc', label: 'Set name (Z–A)' },
  { value: 'variant-asc', label: 'Variant (A–Z)' },
  { value: 'variant-desc', label: 'Variant (Z–A)' },
  { value: 'qty-asc', label: 'Qty needed (low–high)' },
  { value: 'qty-desc', label: 'Qty needed (high–low)' },
  { value: 'price-asc', label: 'Price (low–high)' },
  { value: 'price-desc', label: 'Price (high–low)' },
  { value: 'line-asc', label: 'Line total (low–high)' },
  { value: 'line-desc', label: 'Line total (high–low)' },
];

const COLUMN_KEYS = new Set<ShoppingSortColumn>(['card', 'set', 'variant', 'qty', 'price', 'line']);

export function parseShoppingSortKey(sort: string): ShoppingSortState {
  if (sort === 'expensive') return { column: 'price', dir: 'desc', key: 'price-desc' };
  if (sort === 'cheap') return { column: 'price', dir: 'asc', key: 'price-asc' };
  if (sort === 'number') return { column: 'card', dir: 'asc', key: 'card-asc' };
  if (sort === 'qty') return { column: 'qty', dir: 'desc', key: 'qty-desc' };
  if (sort === 'name') return { column: 'name', dir: 'asc', key: 'name' };
  if (sort === 'rarity') return { column: 'rarity', dir: 'desc', key: 'rarity' };
  if (!sort || sort === SHOPPING_SORT_DEFAULT) {
    return { column: 'default', dir: 'asc', key: SHOPPING_SORT_DEFAULT };
  }
  const m = /^(card|set|variant|qty|price|line)-(asc|desc)$/.exec(sort);
  if (m) {
    return { column: m[1] as ShoppingSortColumn, dir: m[2] as ShoppingSortDir, key: sort };
  }
  return { column: 'default', dir: 'asc', key: SHOPPING_SORT_DEFAULT };
}

/** Normalize legacy session values onto canonical keys used by the dropdown. */
export function normalizeShoppingSort(sort: string): string {
  return parseShoppingSortKey(sort).key;
}

/**
 * Header click cycle: inactive → ascending → descending → default (set order).
 * Running total uses the same key as Line total.
 */
export function cycleShoppingSort(current: string, column: ShoppingSortColumn): string {
  const col = COLUMN_KEYS.has(column) ? column : 'line';
  const parsed = parseShoppingSortKey(current);
  if (parsed.column !== col) return `${col}-asc`;
  if (parsed.dir === 'asc') return `${col}-desc`;
  return SHOPPING_SORT_DEFAULT;
}

/** `aria-sort` for a header. Running total mirrors Line total. */
export function shoppingSortAria(
  current: string,
  column: ShoppingSortColumn | 'running',
): 'ascending' | 'descending' | 'none' {
  const target: ShoppingSortColumn = column === 'running' ? 'line' : column;
  const parsed = parseShoppingSortKey(current);
  if (parsed.column !== target) return 'none';
  return parsed.dir === 'asc' ? 'ascending' : 'descending';
}

export function shoppingSortIndicator(current: string, column: ShoppingSortColumn | 'running'): '↑' | '↓' | '' {
  const aria = shoppingSortAria(current, column);
  if (aria === 'ascending') return '↑';
  if (aria === 'descending') return '↓';
  return '';
}

/** Minimal line shape needed by shopping comparators. */
export interface SortableShoppingLine {
  setName: string;
  qty: number;
  slot: Pick<Slot, 'localId' | 'name' | 'variantLabel' | 'rarity' | 'price'>;
}

export function compareCardNumber(a: SortableShoppingLine, b: SortableShoppingLine): number {
  const [ga, sa, na] = numberSortParts(a.slot.localId);
  const [gb, sb, nb] = numberSortParts(b.slot.localId);
  return ga - gb || (sa < sb ? -1 : sa > sb ? 1 : 0) || na - nb || a.slot.name.localeCompare(b.slot.name);
}

/**
 * Nullable numeric compare: missing values always sort last, regardless of direction.
 * `dir` is +1 for ascending, -1 for descending.
 */
export function compareNullableNumber(a: number | null, b: number | null, dir: 1 | -1): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return (a - b) * dir;
}

export function lineTotalValue(line: SortableShoppingLine): number | null {
  return line.slot.price == null ? null : line.slot.price * line.qty;
}

export function compareShoppingLines(
  a: SortableShoppingLine,
  b: SortableShoppingLine,
  sort: string,
): number {
  const { column, dir } = parseShoppingSortKey(sort);
  const sign: 1 | -1 = dir === 'asc' ? 1 : -1;

  if (column === 'default') return 0;
  if (column === 'name') {
    return a.slot.name.localeCompare(b.slot.name) || compareCardNumber(a, b);
  }
  if (column === 'rarity') {
    return (
      (rarityRank(b.slot.rarity) - rarityRank(a.slot.rarity)) ||
      a.slot.rarity.localeCompare(b.slot.rarity) ||
      compareNullableNumber(a.slot.price, b.slot.price, -1)
    );
  }
  if (column === 'card') {
    const c = compareCardNumber(a, b);
    return sign === 1 ? c : -c;
  }
  if (column === 'set') {
    const c = a.setName.localeCompare(b.setName) || compareCardNumber(a, b);
    return sign === 1 ? c : -c;
  }
  if (column === 'variant') {
    const c = a.slot.variantLabel.localeCompare(b.slot.variantLabel) || compareCardNumber(a, b);
    return sign === 1 ? c : -c;
  }
  if (column === 'qty') {
    const c = (a.qty - b.qty) * sign;
    return c || compareCardNumber(a, b);
  }
  if (column === 'price') {
    return compareNullableNumber(a.slot.price, b.slot.price, sign) || compareCardNumber(a, b);
  }
  if (column === 'line') {
    return compareNullableNumber(lineTotalValue(a), lineTotalValue(b), sign) || compareCardNumber(a, b);
  }
  return 0;
}

/** In-place sort; default / set-order key leaves the list order unchanged. */
export function sortShoppingLines<T extends SortableShoppingLine>(lines: T[], sort: string): T[] {
  if (parseShoppingSortKey(sort).column === 'default') return lines;
  lines.sort((a, b) => compareShoppingLines(a, b, sort));
  return lines;
}
