// Subsets that come in the same booster packs as a main set but that the card databases list as a
// separate set. A real master-set binder keeps them together, so Card Vault merges them into the main set.

export interface Subset {
  id: string;
  name: string;
  /** Short code put in front of plain numbers so they don't clash with the main set (e.g. CC001). */
  code: string;
  /**
   * Binder order for this subset when it differs from the card database's numbering: database number → the
   * number shown and sorted by. Marks are kept on the card itself, so this only moves pockets.
   */
  renumber?: Record<string, string>;
}

// 30th Celebration Classic Collection in the order of PokéCottage's 30th Celebration master set checklist
// (TCGdex numbers them differently). Darkrai & Cresselia LEGEND halves matched by TCGplayer product id.
const CC_30TH_ORDER = [
  '014', '001', '005', '015', '007', '024', '029', '002', '006', '025', '003', '022', '010', '011', '018',
  '019', '020', '021', '016', '004', '023', '009', '017', '013', '008', '028', '012', '026', '027', '030',
];

export const SUBSETS: Record<string, Subset[]> = {
  '30th': [{
    id: '30th-c', name: 'Classic Collection', code: 'CC',
    renumber: Object.fromEntries(CC_30TH_ORDER.map((n, i) => [n, String(i + 1).padStart(3, '0')])),
  }],
  cel25: [{ id: 'cel25cc', name: 'Classic Collection', code: 'CC' }],
  swsh9: [{ id: 'swsh9tg', name: 'Trainer Gallery', code: 'TG' }],
  swsh10: [{ id: 'swsh10tg', name: 'Trainer Gallery', code: 'TG' }],
  swsh11: [{ id: 'swsh11tg', name: 'Trainer Gallery', code: 'TG' }],
  swsh12: [{ id: 'swsh12tg', name: 'Trainer Gallery', code: 'TG' }],
  'swsh12.5': [{ id: 'swsh12.5gg', name: 'Galarian Gallery', code: 'GG' }],
  sm115: [{ id: 'sma', name: 'Shiny Vault', code: 'SV' }],
  'swsh4.5': [{ id: 'swsh4.5sv', name: 'Shiny Vault', code: 'SV' }],
  ex10: [{ id: 'exu', name: 'Unown Collection', code: 'U' }],
};

/** Empty duplicate listings whose cards are already inside the main set (Legendary Treasures has RC1–RC25). */
const DUPLICATES: Record<string, string> = { rc: 'bw11' };

/** subset id -> main set id (their own tiles are hidden from the library) */
export const SUBSET_PARENT: Record<string, string> = {
  ...Object.fromEntries(Object.entries(SUBSETS).flatMap(([parent, subs]) => subs.map((s) => [s.id, parent]))),
  ...DUPLICATES,
};

/**
 * Optional extras for every set of an era — modern sets don't number their basic energies, they come from the
 * era's energy set. Shown at the back of the binder only if you tick them (Back of binder).
 */
/** Sets whose binder doesn't get the era's basic energies (their own energies are listed in setPromos.ts). */
export const NO_ERA_EXTRAS = new Set(['30th']);

export const ERA_EXTRAS: Record<string, Subset & { optional: true }> = {
  me: { id: 'mee', name: 'Basic energies', code: 'E', optional: true },
  sv: { id: 'sve', name: 'Basic energies', code: 'E', optional: true },
};
