// "Where does this card come from?" and "Find it" links.
// The card APIs don't list exact products, so this is worked out from the set type, variant and
// stamp — written as guidance, not a guarantee.
import type { SetData, Slot } from '../data/types';

const STAMP_SOURCE: Record<string, string> = {
  'set-logo': 'Set-logo stamped promo — included in special products for this set (such as blister packs, Elite Trainer Boxes or collection boxes) rather than booster packs.',
  prerelease: 'Prerelease promo — from the Build & Battle / prerelease kit for this set.',
  staff: 'Staff-stamped promo — given to event staff at prerelease events (scarce).',
  'pokemon-center': 'Pokémon Center exclusive — from Pokémon Center products (for example the Pokémon Center Elite Trainer Box).',
  'player-rewards-program': 'Play! Pokémon Player Rewards — earned at organized play events.',
  'professor-program': 'Professor Program promo — given to Play! Pokémon professors.',
  'countdown-calendar': 'Holiday countdown / advent calendar product.',
  'pokemon-day': 'Pokémon Day promotion.',
  gamestop: 'GameStop retailer promotion.',
  'eb-games': 'EB Games retailer promotion.',
  snowflake: 'Holiday calendar (snowflake stamp).',
  'w-promo': 'W-stamped promo from early Wizards-era promotions.',
};

export function cardSource(slot: Slot, set: Pick<SetData, 'name' | 'isPromoSet' | 'id'>, seriesId?: string): string[] {
  const parts = slot.variantKey.split('.');
  const [type] = parts;
  const out: string[] = [];
  if (slot.subset && !set.isPromoSet) {
    out.push(`Part of the ${slot.subset} subset of ${set.name} — pulled from ${set.name} booster packs (and products containing them), in place of a regular card.`);
    return out;
  }
  if (set.isPromoSet) {
    out.push(
      `${set.name}: promos are given out through special products — collection boxes, tins, blister packs, premium collections, Elite Trainer Boxes, events or magazine inserts. Search the card number (${slot.localId}) to find which product included it.`,
    );
  } else if (seriesId === 'tk' || /trainer kit/i.test(set.name)) {
    out.push(`Found in the ${set.name} product (a pre-built two-player starter kit), not in booster packs.`);
  } else if (seriesId === 'mc' || /mcdonald/i.test(set.name)) {
    out.push("Given out in McDonald's Happy Meal promotions.");
  } else if (/energy/i.test(set.name) && /energy/i.test(slot.name)) {
    out.push('Basic Energy — comes in Elite Trainer Boxes, Build & Battle boxes, theme/battle decks and energy packs.');
  }
  for (const p of parts.slice(1)) {
    if (STAMP_SOURCE[p]) out.push(STAMP_SOURCE[p]);
  }
  // Any other stamp is still a promo printing — never a booster-pack card.
  if (slot.promo && !set.isPromoSet && !out.length) {
    const stampText = slot.variantLabel.includes('·') ? slot.variantLabel.split('·')[1].trim() : 'stamped';
    out.push(`Promo version (${stampText}) — from a special product, event or retailer promotion tied to ${set.name}, not from booster packs.`);
  }
  if (!set.isPromoSet && !out.length) {
    const base = `Booster packs of ${set.name}`;
    if (parts.includes('1st-edition')) out.push(`1st Edition booster packs of ${set.name} (first print run).`);
    else if (parts.includes('shadowless')) out.push(`Early "shadowless" print run of ${set.name} booster packs.`);
    else if (parts.includes('pokeball')) out.push(`${base} — Poké Ball pattern reverse holo (replaces a reverse holo slot).`);
    else if (parts.includes('masterball')) out.push(`${base} — Master Ball pattern reverse holo (rarer than Poké Ball pattern).`);
    else if (parts.includes('cosmos')) out.push('Cosmos holo version — usually from blister packs, tins or collection boxes rather than booster packs.');
    else if (parts.includes('jumbo')) out.push('Oversized jumbo card — included in collection boxes and special products.');
    else if (type === 'reverse') out.push(`${base} — reverse holo slot (one per pack).`);
    else if (/promo/i.test(slot.rarity)) out.push('Promo version — from special products or events tied to this set.');
    else out.push(`${base}${slot.rarity && slot.rarity !== 'Unknown' ? ` — ${slot.rarity}` : ''}. Also in booster bundles, Elite Trainer Boxes and other products that include this set's packs.`);
  }
  return out;
}

/** Search text that identifies this exact card. */
export function searchQuery(slot: Slot, setName: string, official?: number) {
  const num = /^\d+$/.test(slot.localId) && official ? `${slot.localId}/${String(official).padStart(slot.localId.length, '0')}` : slot.localId;
  const variant = slot.variantKey.startsWith('reverse')
    ? 'reverse holo'
    : slot.variantKey.includes('1st-edition')
      ? '1st edition'
      : slot.variantKey.includes('pokeball')
        ? 'poke ball'
        : slot.variantKey.includes('masterball')
          ? 'master ball'
          : '';
  return { full: `${slot.name} ${num} ${setName} ${variant}`.replace(/\s+/g, ' ').trim(), short: `${slot.name} ${setName}` };
}

export function findLinks(slot: Slot, setName: string, official?: number) {
  const q = searchQuery(slot, setName, official);
  return {
    tcgplayer: slot.tcgplayerProductId
      ? `https://www.tcgplayer.com/product/${slot.tcgplayerProductId}`
      : `https://www.tcgplayer.com/search/pokemon/product?productLineName=pokemon&q=${encodeURIComponent(`${slot.name} ${slot.localId}`)}&view=grid`,
    tcgplayerSearch: `https://www.tcgplayer.com/search/pokemon/product?productLineName=pokemon&q=${encodeURIComponent(`${slot.name} ${slot.localId}`)}&view=grid`,
    ebay: `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q.full)}&_sacat=183454`,
  };
}
