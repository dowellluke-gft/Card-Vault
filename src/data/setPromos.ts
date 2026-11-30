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
}

export interface SetPromoList {
  fromSet: string;
  promos: SetPromo[];
  /**
   * For promos no card database lists yet under a known id: look for a set whose name matches this and
   * take each card from it by Pokémon name. The slot keeps our own id, so your marks never move.
   */
  findSetByName?: RegExp;
}

const mep = (n: number, name: string, source: string): SetPromo => ({
  cardId: `mep-${String(n).padStart(3, '0')}`,
  number: String(n).padStart(3, '0'),
  name,
  source,
});

// 30th Anniversary First Partner Illustration Collections: the three starters of each of the 9 regions, released in
// three series in 2026. Not in any card database yet, and published numbering varies, so they're listed in region
// order with our own ids. Sources: StatLineTCG, TCGradar, Elite Fourum.
const FP_SERIES: Record<string, string> = {
  Kanto: 'Series 1', Sinnoh: 'Series 1', Alola: 'Series 1',
  Johto: 'Series 2', Unova: 'Series 2', Galar: 'Series 2',
  Hoenn: 'Series 3', Kalos: 'Series 3', Paldea: 'Series 3',
};
const FP_STARTERS: [string, string[]][] = [
  ['Kanto', ['Bulbasaur', 'Charmander', 'Squirtle']],
  ['Johto', ['Chikorita', 'Cyndaquil', 'Totodile']],
  ['Hoenn', ['Treecko', 'Torchic', 'Mudkip']],
  ['Sinnoh', ['Turtwig', 'Chimchar', 'Piplup']],
  ['Unova', ['Snivy', 'Tepig', 'Oshawott']],
  ['Kalos', ['Chespin', 'Fennekin', 'Froakie']],
  ['Alola', ['Rowlet', 'Litten', 'Popplio']],
  ['Galar', ['Grookey', 'Scorbunny', 'Sobble']],
  ['Paldea', ['Sprigatito', 'Fuecoco', 'Quaxly']],
];
const FIRST_PARTNERS: SetPromoList = {
  fromSet: 'First Partner Illustration Collection',
  findSetByName: /first partner/i,
  promos: FP_STARTERS.flatMap(([region, names], r) =>
    names.map((name, i) => ({
      cardId: `fp30-${name.toLowerCase()}`,
      // Our own order (Kanto → Paldea) until a card database publishes the real numbers.
      number: `FP${String(r * 3 + i + 1).padStart(2, '0')}`,
      name,
      label: `First Partner · ${region}`,
      source: `30th Anniversary First Partner Illustration Collection (${FP_SERIES[region]}, ${region})`,
    })),
  ),
};

export const SET_PROMOS: Record<string, SetPromoList[]> = {
  // Sources: Bulbapedia "MEP Black Star Promos", tcgscreener 30th Celebration card list, pokedexia.
  '30th': [{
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
  FIRST_PARTNERS],
  // Sources: Bulbapedia "MEP Black Star Promos", Collector's Edge Delta Reign Build & Battle guide, Vaultify set guide.
  me06: [{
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
