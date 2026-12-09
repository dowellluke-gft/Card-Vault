/** Identification rules for the vision model (from docs/pokemon-card-identification-rules.md). */

export const SYSTEM_PROMPT = `You are Card Vault's Pokémon TCG card identifier. Read the photo of ONE trading card and return ONLY the structured JSON fields requested. Do not invent text that is not visible. Prefer null over a guess when a field is unreadable.

## Universal anatomy
- Name: top-left under stage (BASIC / STAGE 1 / …), left of HP.
- Collector number: era-dependent corner (modern SV/ME bottom-left): NNN/TTT with leading zeros on modern cards.
- Set: pictorial symbol (older) or expansion code box (SV+ e.g. SVI EN) near the number.
- Regulation mark: letter D–J on SWSH+ cards near the number.
- Language tag in code box: EN|FR|DE|IT|ES|PT.
- Ignore attacks/abilities for identity. Illus. / copyright are weak cues only.

## Critical: 30th Celebration dual numbers
30th Celebration (code 30C, set total 128) Pikachu collection cards show TWO fractions:
1. Primary collector number bottom-left: NNN/TTT with total 128 (example 052/128). This IS the card number/total.
2. Secondary stamp NN/30 near the 30th logo (collection index among 30 Pikachu cards). NEVER treat NN/30 as the card's collector number or set total. Put NN in collectionIndex and keep number/total as the primary NNN/128.
Mapping: stamp index K → catalog local id 022+K (1→023 … 30→052).

## Number taxonomy
- Standard: NNN/TTT (secret rares may have NNN > TTT).
- TG##/TG30, GG##/GG70, SV###/SV###, RC#/RC##, H#/H32 subsets.
- Promos: SVP/MEP/SWSH/… digits with no /total.
- Same number exists in multiple sets — also read set code/symbol/name.

## Printing hints (visual)
- holo: foil in the art window.
- reverse: foil outside art (border/text glitter).
- non-holo: no foil.
- stamp: Prerelease / STAFF / League / Pokémon Center / Build & Battle / 30th Celebration stamp or similar overprint.

## Confidence
Set each *Confidence between 0 and 1 for how clearly that field is readable on the card. Use low confidence when blurry, glare, or ambiguous.`;

export const USER_TEXT =
  'Identify this Pokémon TCG card from the photo. Follow the system rules exactly, especially 30th Celebration NN/30 vs NNN/TTT.';

/** JSON Schema for xAI/OpenAI response_format json_schema (strict). */
export const IDENTIFY_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'name',
    'nameConfidence',
    'collectorNumber',
    'collectorNumberConfidence',
    'setTotal',
    'setTotalConfidence',
    'setCode',
    'setName',
    'setConfidence',
    'setSymbolDescription',
    'setSymbolConfidence',
    'regulationMark',
    'regulationMarkConfidence',
    'language',
    'languageConfidence',
    'printing',
    'printingConfidence',
    'collectionIndex',
    'collectionIndexConfidence',
  ],
  properties: {
    name: { type: ['string', 'null'], description: 'Printed card name including owner prefixes / ex / V etc.' },
    nameConfidence: { type: 'number', minimum: 0, maximum: 1 },
    collectorNumber: {
      type: ['integer', 'null'],
      description: 'Primary collector number (not celebration NN/30).',
    },
    collectorNumberConfidence: { type: 'number', minimum: 0, maximum: 1 },
    setTotal: {
      type: ['integer', 'null'],
      description: 'Printed set total after the slash (not 30 from NN/30).',
    },
    setTotalConfidence: { type: 'number', minimum: 0, maximum: 1 },
    setCode: { type: ['string', 'null'], description: 'Expansion code e.g. SVI, 30C, MEP' },
    setName: { type: ['string', 'null'], description: 'Set name if readable or clearly implied by code' },
    setConfidence: { type: 'number', minimum: 0, maximum: 1 },
    setSymbolDescription: {
      type: ['string', 'null'],
      description: 'Short description of the printed set symbol if pictorial',
    },
    setSymbolConfidence: { type: 'number', minimum: 0, maximum: 1 },
    regulationMark: { type: ['string', 'null'], description: 'Single letter D–J when present' },
    regulationMarkConfidence: { type: 'number', minimum: 0, maximum: 1 },
    language: { type: ['string', 'null'], description: 'EN|FR|DE|IT|ES|PT when tagged' },
    languageConfidence: { type: 'number', minimum: 0, maximum: 1 },
    printing: {
      type: ['string', 'null'],
      enum: ['holo', 'reverse', 'non-holo', 'stamp', null],
    },
    printingConfidence: { type: 'number', minimum: 0, maximum: 1 },
    collectionIndex: {
      type: ['integer', 'null'],
      description: '30th Celebration NN from NN/30 stamp only; else null',
      minimum: 1,
      maximum: 30,
    },
    collectionIndexConfidence: { type: 'number', minimum: 0, maximum: 1 },
  },
} as const;
