// Data-driven Pokémon TCG identification rules backed by setCatalog.json
// (TCGdex-generated) and the exhaustive rules doc.

import catalog from './setCatalog.json';
import {
  CELEBRATION_COLLECTION_TOTAL,
  celebrationBindingFromIndex,
  isCelebrationCollectionFraction,
} from './celebrationIndex';
import { SET_CODE_TO_ID, isKnownSetCode, isPromoSetCode } from './setCodes';

export type EraId =
  | 'wizards'
  | 'ecard'
  | 'ex'
  | 'dp-hgss'
  | 'bw'
  | 'xy'
  | 'sm'
  | 'swsh'
  | 'sv'
  | 'mega'
  | 'misc';

export interface SetRuleRow {
  id: string;
  name: string;
  seriesId: string;
  seriesName?: string;
  releaseDate: string | null;
  official: number | null;
  total: number | null;
  abbreviation: string | null;
  symbol: string | null;
  era: EraId;
  layout: string;
  numberCorner: string;
  setMarkKind: string;
  numberFormat: string;
  numberRegex: string;
  regulationMarkTypical: string | null;
  secretCount: number | null;
  variants: {
    normal: boolean;
    holo: boolean;
    reverse: boolean;
    firstEdition: boolean;
  };
}

export interface EraLayout {
  id: string;
  numberCorner: string;
  setMark: string;
  numberFormat: string;
  numberRegex: string;
  regulation: string | null;
  notes: string;
}

type CatalogFile = {
  generatedAt: string;
  sources: string[];
  layouts: Record<string, EraLayout>;
  count: number;
  sets: SetRuleRow[];
};

const DATA = catalog as CatalogFile;
const BY_ID = new Map(DATA.sets.map((s) => [s.id, s]));
const BY_CODE = new Map<string, SetRuleRow[]>();
for (const s of DATA.sets) {
  if (!s.abbreviation) continue;
  const key = s.abbreviation.toUpperCase();
  const list = BY_CODE.get(key) ?? [];
  list.push(s);
  BY_CODE.set(key, list);
}

export function catalogGeneratedAt(): string {
  return DATA.generatedAt;
}

export function catalogSources(): readonly string[] {
  return DATA.sources;
}

export function allSetRules(): readonly SetRuleRow[] {
  return DATA.sets;
}

export function setRuleById(id: string): SetRuleRow | undefined {
  return BY_ID.get(id);
}

export function setRulesByCode(code: string): SetRuleRow[] {
  const key = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return BY_CODE.get(key) ?? [];
}

export function eraLayout(era: string): EraLayout | undefined {
  return DATA.layouts[era];
}

export function layoutForSetId(setId: string): EraLayout | undefined {
  const row = BY_ID.get(setId);
  return row ? DATA.layouts[row.era] : undefined;
}

/** Infer era from a printed set code when the set id is not yet known. */
export function eraForSetCode(code: string): EraId | null {
  const rows = setRulesByCode(code);
  if (rows[0]) return rows[0].era;
  const id = SET_CODE_TO_ID[code.toUpperCase()];
  if (id) return BY_ID.get(id)?.era ?? null;
  if (isPromoSetCode(code)) {
    const c = code.toUpperCase();
    if (c === 'SVP' || c === 'MEP') return c === 'MEP' ? 'mega' : 'sv';
    if (c === 'SWSH') return 'swsh';
    if (c === 'SMP' || c === 'SM') return 'sm';
    if (c === 'XYP' || c === 'XY') return 'xy';
    if (c === 'BWP' || c === 'BW') return 'bw';
    if (c === 'DPP' || c === 'DP' || c === 'HGSS') return 'dp-hgss';
  }
  return null;
}

export interface ParsedNumberRule {
  kind: 'fraction' | 'subset' | 'promo' | 'celebration-index' | 'unknown';
  number: number | null;
  total: number | null;
  prefix: string;
  collectionIndex: number | null;
  setCodeHint: string;
  eraHint: EraId | null;
}

const SUBSET_FRACTION =
  /\b(TG|GG|SV|RC|SH|H)\s*0*([0-9]{1,3})\s*[\/|]\s*\1?\s*0*([0-9]{1,3})\b/gi;
const PROMO =
  /\b(SVP|SWSH|SMP|XYP|BWP|MEP|DPP|HGSS|SM|XY|BW|DP|NP)\s*(?:EN|PT|DE|FR|IT|ES)?\s*([0-9]{1,4})\b/gi;
const PLAIN_FRACTION =
  /\b([A-Za-z]{0,4})?\s*([0-9]{1,3})\s*[\/|]\s*([A-Za-z]{0,4})?\s*([0-9]{2,3})\b/g;

/** Era-aware parse of a bottom-strip number text into structured number fields. */
export function parseNumberByRules(text: string): ParsedNumberRule {
  if (!text.trim()) {
    return emptyNumber();
  }

  // Letter-prefixed subsets (TG/GG/…) before plain NN/30 celebration stamps.
  for (const m of text.matchAll(SUBSET_FRACTION)) {
    const prefix = (m[1] ?? '').toUpperCase();
    const number = Number(m[2]);
    const total = Number(m[3]);
    if (!Number.isFinite(number) || !Number.isFinite(total)) continue;
    return {
      kind: 'subset',
      number,
      total,
      prefix,
      collectionIndex: null,
      setCodeHint: '',
      eraHint: prefix === 'TG' || prefix === 'GG' || prefix === 'SV' ? 'swsh' : prefix === 'RC' ? 'bw' : 'ecard',
    };
  }

  // Unprefixed NN/30 — celebration collection index, never a card number.
  for (const m of text.matchAll(PLAIN_FRACTION)) {
    const left = (m[1] ?? '').toUpperCase();
    const right = (m[3] ?? '').toUpperCase();
    if (left || right) continue;
    const number = Number(m[2]);
    const total = Number(m[4]);
    if (isCelebrationCollectionFraction(number, total)) {
      return {
        kind: 'celebration-index',
        number: null,
        total: null,
        prefix: '',
        collectionIndex: number,
        setCodeHint: '30C',
        eraHint: 'mega',
      };
    }
  }

  for (const m of text.matchAll(PROMO)) {
    const setCodeHint = (m[1] ?? '').toUpperCase();
    const number = Number(m[2]);
    if (!Number.isFinite(number)) continue;
    return {
      kind: 'promo',
      number,
      total: null,
      prefix: '',
      collectionIndex: null,
      setCodeHint,
      eraHint: eraForSetCode(setCodeHint),
    };
  }

  let best: ParsedNumberRule | null = null;
  for (const m of text.matchAll(PLAIN_FRACTION)) {
    const left = (m[1] ?? '').toUpperCase();
    const right = (m[3] ?? '').toUpperCase();
    const prefix = left && left === right ? left : '';
    const number = Number(m[2]);
    const total = Number(m[4]);
    if (!Number.isFinite(number) || !Number.isFinite(total)) continue;
    if (isCelebrationCollectionFraction(number, total)) continue;
    if (total < 10 || total > 400 || number < 1 || number > 400) continue;
    const hit: ParsedNumberRule = {
      kind: 'fraction',
      number,
      total,
      prefix,
      collectionIndex: null,
      setCodeHint: '',
      eraHint: null,
    };
    // Prefer larger totals (real set sizes over tiny stamp twins already excluded).
    if (!best || (hit.total ?? 0) > (best.total ?? 0)) best = hit;
  }
  if (best) {
    // Attach set candidates by printed total.
    const byTotal = DATA.sets.filter((s) => s.official === best!.total || s.total === best!.total);
    if (byTotal.length === 1 && byTotal[0].abbreviation) {
      best.setCodeHint = byTotal[0].abbreviation;
      best.eraHint = byTotal[0].era;
    }
    return best;
  }

  return emptyNumber();
}

function emptyNumber(): ParsedNumberRule {
  return {
    kind: 'unknown',
    number: null,
    total: null,
    prefix: '',
    collectionIndex: null,
    setCodeHint: '',
    eraHint: null,
  };
}

/** Cross-check number+total against catalog set sizes. */
export function totalsMatchSet(setId: string, total: number | null): boolean {
  if (total == null) return false;
  const row = BY_ID.get(setId);
  if (!row) return false;
  return row.official === total || row.total === total;
}

/** Resolve celebration index to catalog set row + card local id. */
export function resolveCelebrationIndex(index: number) {
  const binding = celebrationBindingFromIndex(index);
  if (!binding) return null;
  return { binding, set: BY_ID.get(binding.setId) ?? null };
}

export function knownRegulationMarks(): readonly string[] {
  return ['D', 'E', 'F', 'G', 'H', 'I', 'J'];
}

export function isValidRegulationMark(mark: string): boolean {
  return knownRegulationMarks().includes(mark.toUpperCase());
}

/** Merge static SET_CODE_TO_ID with catalog abbreviations for OCR acceptance. */
export function isCatalogSetCode(code: string): boolean {
  if (isKnownSetCode(code)) return true;
  return setRulesByCode(code).length > 0;
}

export function coverageReport() {
  const eras = new Map<string, number>();
  let withCode = 0;
  let withSymbol = 0;
  let withReg = 0;
  for (const s of DATA.sets) {
    eras.set(s.era, (eras.get(s.era) ?? 0) + 1);
    if (s.abbreviation) withCode++;
    if (s.symbol) withSymbol++;
    if (s.regulationMarkTypical) withReg++;
  }
  return {
    sets: DATA.sets.length,
    generatedAt: DATA.generatedAt,
    eras: Object.fromEntries(eras),
    withCode,
    withSymbol,
    withReg,
    celebrationTotal: CELEBRATION_COLLECTION_TOTAL,
    sources: DATA.sources.length,
  };
}
