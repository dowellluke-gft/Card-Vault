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

/** True when the multi-select is unrestricted (empty = All). */
export function isUnrestricted(selected: readonly string[]): boolean {
  return selected.length === 0;
}

/** OR match: empty selected means pass; otherwise value must be in selected. */
export function matchesMulti(selected: readonly string[], value: string | undefined | null): boolean {
  if (isUnrestricted(selected)) return true;
  if (value == null || value === '') return false;
  return selected.includes(value);
}

/** OR match when an item can belong to several values (e.g. activity kinds). */
export function matchesMultiAny(selected: readonly string[], values: readonly (string | undefined | null)[]): boolean {
  if (isUnrestricted(selected)) return true;
  return values.some((v) => v != null && v !== '' && selected.includes(v));
}

export function toggleMulti(selected: readonly string[], value: string): string[] {
  return selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value];
}

/** All = unrestricted (empty). Clear = same — select none means no restriction. */
export function clearMulti(): string[] {
  return [];
}

export function selectAllMulti(options: readonly string[]): string[] {
  return [...options];
}

/**
 * Selecting every available option is equivalent to unrestricted for filtering.
 * Normalize to [] so summaries and persistence stay compact.
 */
export function normalizeMulti(selected: readonly string[], options: readonly string[]): string[] {
  if (!selected.length) return [];
  if (options.length > 0 && options.every((o) => selected.includes(o)) && selected.every((s) => options.includes(s))) {
    return [];
  }
  return [...selected];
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
): T[] {
  const needle = filters.q.trim().toLowerCase().replace(/^#/, '');
  const cap = Number(filters.maxPrice);
  return lines.filter((l) => {
    if (!matchesMulti(filters.rarities, l.slot.rarity)) return false;
    if (!matchesMulti(filters.kinds, variantKind(l.slot))) return false;
    if (!matchesMulti(filters.groups, slotGroupId(l.slot, !!l.isPromoSet))) return false;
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

/** Restrict needing-copies to the selected copy names (empty = all). */
export function filterCopiesNeeding<T extends { name: string }>(need: T[], copyNames: readonly string[]): T[] {
  if (isUnrestricted(copyNames)) return need;
  return need.filter((c) => copyNames.includes(c.name));
}

export interface ActiveChip {
  key: string;
  dimension: string;
  value: string;
  label: string;
}

export function shoppingActiveChips(
  filters: ShoppingFilterState,
  labels: {
    setName: (id: string) => string;
    kindLabel?: (k: string) => string;
    groupLabel?: (g: string) => string;
  },
): ActiveChip[] {
  const chips: ActiveChip[] = [];
  for (const id of filters.sets) chips.push({ key: `set:${id}`, dimension: 'sets', value: id, label: labels.setName(id) });
  for (const n of filters.copies) chips.push({ key: `copy:${n}`, dimension: 'copies', value: n, label: n });
  for (const r of filters.rarities) chips.push({ key: `rarity:${r}`, dimension: 'rarities', value: r, label: r });
  for (const k of filters.kinds) {
    chips.push({
      key: `kind:${k}`,
      dimension: 'kinds',
      value: k,
      label: labels.kindLabel?.(k) ?? VARIANT_KIND_LABEL[k as VariantKind] ?? k,
    });
  }
  for (const g of filters.groups) {
    chips.push({
      key: `group:${g}`,
      dimension: 'groups',
      value: g,
      label: labels.groupLabel?.(g) ?? slotGroupLabel(g),
    });
  }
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
  return { ...filters, [key]: list.filter((v) => v !== chip.value) };
}

export function activityActiveChips(
  filters: ActivityFilterState,
  labels: { setName: (id: string) => string; kindLabel: (k: string) => string },
): ActiveChip[] {
  const chips: ActiveChip[] = [];
  for (const id of filters.sets) chips.push({ key: `set:${id}`, dimension: 'sets', value: id, label: labels.setName(id) });
  for (const n of filters.copies) chips.push({ key: `copy:${n}`, dimension: 'copies', value: n, label: n });
  for (const k of filters.kinds) chips.push({ key: `kind:${k}`, dimension: 'kinds', value: k, label: labels.kindLabel(k) });
  for (const r of filters.rarities) chips.push({ key: `rarity:${r}`, dimension: 'rarities', value: r, label: r });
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
  return { ...filters, [key]: list.filter((v) => v !== chip.value) };
}

export function matchesDateRange(at: number, fromDate: string, toDate: string): boolean {
  const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : 0;
  const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : Infinity;
  return at >= fromMs && at <= toMs;
}
