// Black Star promos that belong with a particular set. The card databases don't record this link, so it's
// kept here by hand, checked against published promo lists. They're added to the back of that set's binder.
//
// A promo the database doesn't have yet still gets a slot (number + name, no picture/price); once the
// database adds it, its real picture, variants and price replace the placeholder on the next refresh.

export interface SetPromo {
  /** TCGdex card id, e.g. "mep-094" */
  cardId: string;
  number: string;
  name: string;
  /** Where it comes from, shown in the card's details. */
  source: string;
  /** Label shown on the slot before the card database has the card (default "Promo"). */
  label?: string;
  /**
   * A printing the card database doesn't list (e.g. a deck-stamped reprint): always one fixed pocket with this
   * label and picture, never looked up in the database.
   */
  fixed?: { label: string; image?: string; tcgplayerId?: number };
}

export interface SetPromoList {
  /** Name of this group of promos at the back of the binder (you can reorder groups). */
  group: string;
  fromSet: string;
  promos: SetPromo[];
  /** Jumbo (oversized) printings of these promos go in this separate group instead (they don't fit a pocket). */
  jumboGroup?: string;
}

import { ENERGIES_30TH, VARIANTS_30TH } from './guides/30th';

const mep = (n: number, name: string, source: string): SetPromo => ({
  cardId: `mep-${String(n).padStart(3, '0')}`,
  number: String(n).padStart(3, '0'),
  name,
  source,
});

// 30th Anniversary First Partner Illustration Collections: the three starters of every region, released in three
// series during 2026 and numbered MEP 037–063 in series order. Sources: StatLineTCG, Bill's Archive, collector listings
// (Bulbasaur 037 / Charmander 038 / Squirtle 039 confirmed from a real card).
const FP_SERIES: [string, string, string[]][] = [
  ['Series 1', 'Kanto', ['Bulbasaur', 'Charmander', 'Squirtle']],
  ['Series 1', 'Sinnoh', ['Turtwig', 'Chimchar', 'Piplup']],
  ['Series 1', 'Alola', ['Rowlet', 'Litten', 'Popplio']],
  ['Series 2', 'Johto', ['Chikorita', 'Cyndaquil', 'Totodile']],
  ['Series 2', 'Unova', ['Snivy', 'Tepig', 'Oshawott']],
  ['Series 2', 'Galar', ['Grookey', 'Scorbunny', 'Sobble']],
  ['Series 3', 'Hoenn', ['Treecko', 'Torchic', 'Mudkip']],
  ['Series 3', 'Kalos', ['Chespin', 'Fennekin', 'Froakie']],
  ['Series 3', 'Paldea', ['Sprigatito', 'Fuecoco', 'Quaxly']],
];
const FIRST_PARTNERS: SetPromo[] = FP_SERIES.flatMap(([series, region, names], r) =>
  names.map((name, i) => ({
    ...mep(37 + r * 3 + i, name, `30th Anniversary First Partner Illustration Collection (${series}, ${region})`),
    label: `First Partner · ${region}`,
  })),
);

/**
 * Earlier versions listed the First Partner cards under temporary ids before their real MEP numbers were known.
 * Marks made on those move to the real cards.
 */
export const RENAMED_CARDS: Record<string, string> = Object.fromEntries(
  FIRST_PARTNERS.map((p) => [`fp30-${p.name.toLowerCase()}`, p.cardId]),
);

export const SET_PROMOS: Record<string, SetPromoList[]> = {
  // Sources: Bulbapedia "MEP Black Star Promos", tcgscreener 30th Celebration card list, pokedexia.
  // The 30th Celebration binder follows PokéCottage's master set guide (see binderSlots.ts for the section order).
  '30th': [{
    group: '30th Celebration promos',
    fromSet: 'MEP Black Star Promos',
    jumboGroup: 'Jumbo promos',
    promos: [
      mep(94, 'Alolan Exeggutor', '30th Celebration poster / sticker collection promo'),
      mep(95, 'Lucario', '30th Celebration poster / sticker collection promo'),
      mep(96, 'Moltres', '30th Celebration poster / sticker collection promo'),
      mep(97, 'Articuno', '30th Celebration poster / sticker collection promo'),
      mep(98, 'Zapdos', '30th Celebration poster / sticker collection promo'),
      mep(99, 'Greninja ex', '30th Celebration collection promo'),
      mep(100, 'Sylveon ex', '30th Celebration collection promo'),
      mep(101, 'Nidorina', '30th Celebration Elite Trainer Box promo'),
      mep(102, 'Victini', '30th Celebration battle deck promo'),
      mep(103, 'Zeraora', '30th Celebration battle deck promo'),
      mep(104, 'Mewtwo', '30th Celebration figure collection promo'),
      mep(105, 'Mew', '30th Celebration figure collection promo'),
      mep(106, 'Ditto', '30th Celebration figure collection promo'),
      mep(107, 'Pikachu ex', '30th Celebration Ultra-Premium Collection (Day) promo'),
      mep(108, 'Espeon ex', '30th Celebration Ultra-Premium Collection (Day) promo'),
      mep(109, 'Pikachu ex', '30th Celebration Ultra-Premium Collection (Night) promo'),
      mep(110, 'Umbreon ex', '30th Celebration Ultra-Premium Collection (Night) promo'),
    ],
  },
  { group: 'First Partner promos', fromSet: 'MEP Black Star Promos', promos: FIRST_PARTNERS },
  { group: '30th Celebration energies', fromSet: 'Mega Evolution Energy', promos: ENERGIES_30TH },
  { group: '30th Celebration variants', fromSet: 'Variants', promos: VARIANTS_30TH }],
  // Sources: Bulbapedia "MEP Black Star Promos", Collector's Edge Delta Reign Build & Battle guide, Vaultify set guide.
  me06: [{
    group: 'Delta Reign promos',
    fromSet: 'MEP Black Star Promos',
    promos: [
      mep(111, 'Masquerain', 'Delta Reign Build & Battle Box (prerelease) promo'),
      mep(112, 'Magmortar', 'Delta Reign Build & Battle Box (prerelease) promo'),
      mep(113, 'Enamorus', 'Delta Reign Build & Battle Box (prerelease) promo'),
      mep(114, 'Kommo-o', 'Delta Reign Build & Battle Box (prerelease) promo'),
      mep(115, 'Spritzee', 'Delta Reign single-pack blister promo (Cosmos holo)'),
      mep(116, 'Seel', 'Delta Reign three-pack blister promo'),
      mep(117, 'Kyogre', 'Delta Reign Elite Trainer Box promo'),
    ],
  }],
};

/** card id -> set it's attached to (used to keep your marks when a placeholder becomes a real card) */
export const PROMO_HOME: Record<string, string> = Object.fromEntries(
  Object.entries(SET_PROMOS).flatMap(([setId, lists]) => lists.flatMap((l) => l.promos.map((p) => [p.cardId, setId]))),
);
