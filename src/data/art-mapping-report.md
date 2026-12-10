# Card art mapping audit

Generated 2026-12-09T02:31:04.003Z

> Follow-up: 22 placeholders (MEP 055–063, 111–117, and the six Yellow A alternates) now point at name-checked TCGplayer photos. 17 remain `art-pending` (MEP 120, trainer-kit energies/communication, My First Battle Potion/Switch, and HGSS kit Gyarados — its listed photo is Call of Legends 20/95). See the PR description.



## Summary

| Metric | Count |
| --- | ---: |
| Cards checked | 21439 |
| Correct | 21329 |
| Mismatched | 0 |
| Missing / placeholder | 39 |
| Unchecked (API flaky) | 71 |
| Overwritten by #26 number-match | 6 |
| Restored to name-matched art | 6 |

## Root cause

Before PR #26, cards without a TCGdex picture (notably **30th Classic Collection**) got art at runtime from `fillMissingPrices` via **name-matched** pokemontcg.io cards.
PR #26’s `audit-missing-art.mjs` `recoverPtcg` matched pokemontcg scans by **raw number only** and wrote those URLs into `image-fallbacks.json`.
`me55c` uses **original print numbers** (Misty = 18, Dark Tyranitar = 19), while TCGdex `30th-c` uses sequential `001`–`030`, so Gengar (`30th-c-018`) received Misty’s scan.
`applyCardArt` then ran **before** the live name-matched fill, so the bad static fallback stuck.

## Restored overwrites

| Card | Was showing | Restored to |
| --- | --- | --- |
| 30th-c-004 Genesect EX | Charizard (`https://images.scrydex.com/pokemon/me55c-4/small`) | name-matched `https://images.scrydex.com/pokemon/me55c-11g/small` |
| 30th-c-005 Misty | Delcatty (`https://images.scrydex.com/pokemon/me55c-5/small`) | name-matched `https://images.scrydex.com/pokemon/me55c-18/small` |
| 30th-c-011 Crobat G | Genesect-EX (`https://images.scrydex.com/pokemon/me55c-11g/small`) | name-matched `https://images.scrydex.com/pokemon/me55c-47/small` |
| 30th-c-018 Gengar | Misty (`https://images.scrydex.com/pokemon/me55c-18/small`) | name-matched `https://images.scrydex.com/pokemon/me55c-94/small` |
| 30th-c-019 Darkrai & Cresselia LEGEND | Dark Tyranitar (`https://images.scrydex.com/pokemon/me55c-19/small`) | name-matched `https://images.scrydex.com/pokemon/me55c-99/small` |
| 30th-c-025 Scizor ex | Sneasel (`https://images.scrydex.com/pokemon/me55c-25/small`) | name-matched `https://images.scrydex.com/pokemon/me55c-108/small` |

## Per-set

| Set | Cards | Correct | Mismatched | Missing | Overwritten | Restored | Unchecked |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| mep MEP Black Star Promos | 119 | 102 | 0 | 17 | 0 | 0 | 0 |
| tk-sm-r SM trainer Kit (Alolan Raichu) | 30 | 19 | 0 | 11 | 0 | 0 | 0 |
| xya Yellow A Alternate | 6 | 0 | 0 | 6 | 0 | 0 | 0 |
| tk-hs-g HS trainer Kit (Gyarados) | 30 | 27 | 0 | 3 | 0 | 0 | 0 |
| mfb My First Battle | 34 | 32 | 0 | 2 | 0 | 0 | 0 |
| 30th-c 30th Classic Collection | 30 | 30 | 0 | 0 | 6 | 6 | 0 |
| smp SM Black Star Promos | 248 | 247 | 0 | 0 | 0 | 0 | 1 |
| swsh12.5gg Crown Zenith Galarian Gallery | 70 | 0 | 0 | 0 | 0 | 0 | 70 |

Sets with no gaps or issues are omitted from the table (all correct via TCGdex primary images).

## Remaining mismatches

None found among verified fallbacks.

## Still unresolved

- **MEP First Partner Series 3** (`mep-055`–`mep-063`): no TCGdex/pokemontcg/TCGplayer scan yet → local `art-pending/` placeholders (expected gap, not jumble).
- Other `art-pending/` generated frames listed in `missing-art.json` until a CDN scan appears.
- `replaces: true` entries keep substituting primaries that still 404 on assets.tcgdex.net (fill for broken URLs, not overwrites of working art).

## Not bugs

- Binder jump **#061–#063 → #094–#101**: First Partner promos then 30th Celebration promos (guide layout).
- Two **#101 Nidorina** rows at ~$1.32 and ~$69.55: Holo vs Pokémon Center Exclusive stamp (same art, different variant).
