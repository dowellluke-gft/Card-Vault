/**
 * Shared multi-select list filters for Shopping and Activity.
 * Empty selection on a dimension = no restriction.
 * Within a dimension values OR; across dimensions AND.
 */
import type { Slot } from '../data/types';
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

/** True when nothing is selected — Clear state; list is unrestricted. */
export function isUnrestricted(selected: readonly string[]): boolean {
  return selected.length === 0;
}

/** True when every available option is selected (explicit All). */
export function isAllSelected(selected: readonly string[], options: readonly string[]): boolean {
  return options.length > 0 && options.every((o) => selected.includes(o));
}

/**
 * OR match within a dimension.
 * Empty (Clear) = no restriction. Explicit All (every option selected) = no restriction.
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
  return selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value];
}

/** Clear = deselect everything (no restriction). */
export function clearMulti(): string[] {
  return [];
}

/** All = select every available value (checkboxes all on). */
export function selectAllMulti(options: readonly string[]): string[] {
  return [...options];
}

/** Drop values that are no longer available; keep explicit All / Clear / partial as-is. */
export function pruneMulti(selected: readonly string[], options: readonly string[]): string[] {
  if (!selected.length) return [];
  return selected.filter((s) => options.includes(s));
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

export interface ActivityFilterState {
  sets: string[];
  copies: string[];
  kinds: string[];
  rarities: string[];
  q: string;
  sort: string;
  fromDate: string;
  toDate: string;
}

export const EMPTY_ACTIVITY_FILTERS: ActivityFilterState = {
  sets: [],
  copies: [],
  kinds: [],
  rarities: [],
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
  if (!selected.length) return [];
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
    ...chipsForDimension('sets', filters.sets, options.sets, labels.setName, 'All sets'),
    ...chipsForDimension('copies', filters.copies, options.copies, (n) => n, 'All copies'),
    ...chipsForDimension('rarities', filters.rarities, options.rarities, (r) => r, 'All rarities'),
    ...chipsForDimension(
      'kinds',
      filters.kinds,
      options.kinds,
      (k) => labels.kindLabel?.(k) ?? VARIANT_KIND_LABEL[k as VariantKind] ?? k,
      'All printings',
    ),
    ...chipsForDimension(
      'groups',
      filters.groups,
      options.groups,
      (g) => labels.groupLabel?.(g) ?? slotGroupLabel(g),
      'All types',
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
  return { ...filters, [key]: list.filter((v) => v !== chip.value) };
}

export interface ActivityChipOptions {
  sets: readonly string[];
  copies: readonly string[];
  kinds: readonly string[];
  rarities: readonly string[];
}

export function activityActiveChips(
  filters: ActivityFilterState,
  labels: { setName: (id: string) => string; kindLabel: (k: string) => string },
  options: ActivityChipOptions,
): ActiveChip[] {
  const chips: ActiveChip[] = [
    ...chipsForDimension('sets', filters.sets, options.sets, labels.setName, 'All sets'),
    ...chipsForDimension('copies', filters.copies, options.copies, (n) => n, 'All copies'),
    ...chipsForDimension('kinds', filters.kinds, options.kinds, labels.kindLabel, 'All types'),
    ...chipsForDimension('rarities', filters.rarities, options.rarities, (r) => r, 'All rarities'),
  ];
  if (filters.fromDate) chips.push({ key: 'fromDate', dimension: 'fromDate', value: filters.fromDate, label: `From ${filters.fromDate}` });
  if (filters.toDate) chips.push({ key: 'toDate', dimension: 'toDate', value: filters.toDate, label: `To ${filters.toDate}` });
  if (filters.q.trim()) chips.push({ key: 'q', dimension: 'q', value: filters.q, label: `“${filters.q.trim()}”` });
  return chips;
}

export function removeActivityChip(filters: ActivityFilterState, chip: ActiveChip): ActivityFilterState {
  if (chip.dimension === 'fromDate') return { ...filters, fromDate: '' };
  if (chip.dimension === 'toDate') return { ...filters, toDate: '' };
  if (chip.dimension === 'q') return { ...filters, q: '' };
  const key = chip.dimension as 'sets' | 'copies' | 'kinds' | 'rarities';
  const list = filters[key];
  if (!Array.isArray(list)) return filters;
  if (chip.value === ALL_SENTINEL) return { ...filters, [key]: clearMulti() };
  return { ...filters, [key]: list.filter((v) => v !== chip.value) };
}

export function matchesDateRange(at: number, fromDate: string, toDate: string): boolean {
  const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : 0;
  const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : Infinity;
  return at >= fromMs && at <= toMs;
}
