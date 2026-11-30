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
}

export interface SetPromoList {
  fromSet: string;
  promos: SetPromo[];
}

const mep = (n: number, name: string, source: string): SetPromo => ({
  cardId: `mep-${String(n).padStart(3, '0')}`,
  number: String(n).padStart(3, '0'),
  name,
  source,
});

export const SET_PROMOS: Record<string, SetPromoList> = {
  // Sources: Bulbapedia "MEP Black Star Promos", tcgscreener 30th Celebration card list, pokedexia.
  '30th': {
    fromSet: 'MEP Black Star Promos',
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
  // Sources: Bulbapedia "MEP Black Star Promos", Collector's Edge Delta Reign Build & Battle guide, Vaultify set guide.
  me06: {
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
  },
};

/** card id -> set it's attached to (used to keep your marks when a placeholder becomes a real card) */
export const PROMO_HOME: Record<string, string> = Object.fromEntries(
  Object.entries(SET_PROMOS).flatMap(([setId, l]) => l.promos.map((p) => [p.cardId, setId])),
);
