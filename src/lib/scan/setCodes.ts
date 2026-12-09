// Printed set codes (SVI, PAL, MEP…) → TCGdex set ids. Used when OCR reads the
// bottom-left strip next to the collector number.

/** Official abbreviation → primary TCGdex set id. */
export const SET_CODE_TO_ID: Record<string, string> = {
  // Scarlet & Violet
  SVI: 'sv01',
  PAL: 'sv02',
  OBF: 'sv03',
  MEW: 'sv03.5',
  PAR: 'sv04',
  PAF: 'sv04.5',
  TEF: 'sv05',
  TWM: 'sv06',
  SFA: 'sv06.5',
  SCR: 'sv07',
  SSP: 'sv08',
  PRE: 'sv08.5',
  JTG: 'sv09',
  DRI: 'sv10',
  // Mega Evolution era
  MEG: 'me01',
  PFL: 'me02',
  POR: 'me03',
  // Classic / special
  CEL: 'cel25',
  '30C': '30th',
  // Sword & Shield samples
  SIT: 'swsh12',
  BRS: 'swsh9',
  EVS: 'swsh7',
  // Black Star / promo series (printed as SVP 044, SWSH123, MEP 093…)
  SVP: 'svp',
  SWSH: 'swshp',
  SMP: 'smp',
  XYP: 'xyp',
  BWP: 'bwp',
  MEP: 'mep',
  DPP: 'dpp',
  HGSS: 'hgssp',
};

/** Promo-style prefixes that never print a /total. */
export const PROMO_SET_CODES = new Set(['SVP', 'SWSH', 'SMP', 'XYP', 'BWP', 'MEP', 'DPP', 'HGSS', 'WP', 'NP']);

export function setIdsForCode(code: string): string[] {
  const key = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!key) return [];
  const id = SET_CODE_TO_ID[key];
  return id ? [id] : [];
}

export function isPromoSetCode(code: string): boolean {
  return PROMO_SET_CODES.has(code.toUpperCase().replace(/[^A-Z0-9]/g, ''));
}

/** True when the token is a known printed abbreviation in our catalog map. */
export function isKnownSetCode(token: string): boolean {
  const t = token.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return !!(t && SET_CODE_TO_ID[t]);
}

/** True when a token looks like a printed set code (SVI, MEP, 30C…), not OCR soup. */
export function isPlausibleSetCode(token: string): boolean {
  const t = token.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (t.length < 2 || t.length > 5) return false;
  if (SET_CODE_TO_ID[t]) return true;
  // Unknown but well-formed codes: 2–4 letters, or digit+letter mixes like 30C.
  // Reject vowel-heavy OCR soup (IEEX, AEIO…) — real codes are consonant-heavy acronyms.
  if (/^[A-Z]{2,4}$/.test(t)) {
    const vowels = (t.match(/[AEIOU]/g) ?? []).length;
    if (vowels >= Math.ceil(t.length / 2)) return false;
    return true;
  }
  if (/^\d{1,2}[A-Z]$/.test(t)) return true;
  return false;
}
