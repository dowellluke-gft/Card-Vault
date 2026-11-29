// Turns TCGdex variant descriptions into readable labels, stable keys and the right price.

export interface TcgPrice {
  productId?: number;
  lowPrice?: number | null;
  midPrice?: number | null;
  highPrice?: number | null;
  marketPrice?: number | null;
  directLowPrice?: number | null;
}

export type TcgPricing = { unit?: string; updated?: string } & Record<string, TcgPrice | string | undefined>;

export interface RawVariant {
  type: string;
  subtype?: string;
  size?: string;
  foil?: string;
  stamp?: string[];
  thirdParty?: { tcgplayer?: number };
  pricing?: { tcgplayer?: TcgPricing };
}

const TYPE_LABEL: Record<string, string> = {
  normal: 'Normal',
  holo: 'Holo',
  reverse: 'Reverse Holo',
};

const FOIL_LABEL: Record<string, string> = {
  pokeball: 'Poké Ball',
  masterball: 'Master Ball',
  cosmos: 'Cosmos',
  'energy-symbol': 'Energy Symbol',
  'team-rocket': 'Team Rocket',
};

const STAMP_LABEL: Record<string, string> = {
  '1st-edition': '1st Edition',
  '1st-edition-error': '1st Edition (error)',
  'set-logo': 'Set Logo Stamp',
  'pikachu-tail': 'Pikachu Tail Stamp',
  'grey-star': 'Grey Star Stamp',
  'w-promo': 'W Promo Stamp',
  staff: 'Staff Stamp',
  prerelease: 'Prerelease Stamp',
};

const SUBTYPE_LABEL: Record<string, string> = {
  unlimited: 'Unlimited',
  shadowless: 'Shadowless',
  '1999-2000-copyright': "'99–00 Copyright",
};

const WORD: Record<string, string> = {
  pokemon: 'Pokémon',
  eb: 'EB',
  gamestop: 'GameStop',
  poketour: 'PokéTour',
  ex: 'EX',
  gx: 'GX',
  vmax: 'VMAX',
  tcg: 'TCG',
};

export function titleCase(s: string) {
  return s
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => WORD[w.toLowerCase()] ?? w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

export function variantKey(v: RawVariant): string {
  return [v.type, v.subtype, v.foil, v.size && v.size !== 'standard' ? v.size : '', ...(v.stamp ?? [])]
    .filter(Boolean)
    .join('.');
}

export function isFirstEdition(v: RawVariant) {
  return (v.stamp ?? []).some((s) => s.startsWith('1st-edition'));
}

/** Any stamp other than 1st Edition marks a promo printing that belongs with this set. */
export function isPromoVariant(v: RawVariant) {
  return (v.stamp ?? []).some((s) => !s.startsWith('1st-edition'));
}

export function variantLabel(v: RawVariant): string {
  const parts: string[] = [];
  const stamps = v.stamp ?? [];
  for (const s of stamps.filter((s) => s.startsWith('1st-edition'))) parts.push(STAMP_LABEL[s] ?? titleCase(s));
  if (v.subtype && v.subtype !== 'unlimited') parts.push(SUBTYPE_LABEL[v.subtype] ?? titleCase(v.subtype));
  if (v.foil) parts.push(FOIL_LABEL[v.foil] ?? titleCase(v.foil));
  parts.push(TYPE_LABEL[v.type] ?? titleCase(v.type));
  let label = parts.join(' ');
  if (v.foil && v.type === 'reverse') label = label.replace('Reverse Holo', 'Reverse');
  const extra = stamps.filter((s) => !s.startsWith('1st-edition')).map((s) => STAMP_LABEL[s] ?? `${titleCase(s)} Stamp`);
  if (v.size && v.size !== 'standard') extra.push(titleCase(v.size));
  if (extra.length) label += ` · ${extra.join(', ')}`;
  return label;
}

export function variantOrder(v: RawVariant): number {
  const base = { normal: 0, holo: 1, reverse: 2 }[v.type] ?? 5;
  return (isFirstEdition(v) ? 0 : 10) + base + (v.foil ? 3 : 0) + (v.subtype && v.subtype !== 'unlimited' ? 1 : 0);
}

/** Which TCGplayer price key(s) describe this variant, best first. */
function priceKeyCandidates(v: RawVariant): string[] {
  if (isFirstEdition(v)) {
    return v.type === 'normal'
      ? ['1st-edition-normal', '1st-edition']
      : ['1st-edition-holofoil', '1st-edition'];
  }
  switch (v.type) {
    case 'normal':
      return ['normal', 'unlimited-normal', 'unlimited'];
    case 'reverse':
      return v.foil ? ['holofoil', 'reverse-holofoil'] : ['reverse-holofoil'];
    case 'holo':
      return ['holofoil', 'unlimited-holofoil', 'unlimited'];
    default:
      return [];
  }
}

export function pickPrice(
  v: RawVariant,
  pricing: TcgPricing | undefined,
  allowLoneKey: boolean,
): { price: number; key: string; productId?: number } | null {
  if (!pricing) return null;
  const read = (k: string) => {
    const p = pricing[k];
    if (!p || typeof p !== 'object') return null;
    const val = p.marketPrice ?? p.midPrice ?? null;
    return typeof val === 'number' && val > 0 ? { price: val, key: k, productId: p.productId } : null;
  };
  for (const k of priceKeyCandidates(v)) {
    const r = read(k);
    if (r) return r;
  }
  if (allowLoneKey) {
    const ks = Object.keys(pricing).filter((k) => k !== 'unit' && k !== 'updated');
    if (ks.length === 1) return read(ks[0]);
  }
  return null;
}
