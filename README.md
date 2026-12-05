# Card Vault

A digital binder that mirrors your physical Pokémon card collection. Every Pokémon set is built in as a
full master set (every card, every variant, secret rares and promos), with multiple copies per set,
TCGplayer market prices, value tracking, expenses, a shopping list and backups.

## Opening the app

Card Vault is a website. Once it's published (one-time setup below), open
**https://dowellluke-gft.github.io/Card-Vault/** on your computer or phone. Bookmark it, or on a phone use
"Add to Home Screen". There's nothing to install.

### One-time setup: turn on publishing

1. Open your repository on GitHub: https://github.com/dowellluke-gft/Card-Vault
2. Click **Settings** (top bar), then **Pages** (left sidebar).
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. Click the **Actions** tab, click **Publish Card Vault** on the left, then **Run workflow** → **Run workflow**.
5. Wait about two minutes for the green check mark. Your app is now at the address above.

From then on, every update to the code republishes the site automatically.

> The web address works for anyone who has the link (that's how GitHub Pages works, even for a private
> repository). By default your collection stays in this browser's storage. If you sign in, it also syncs
> to your Card Vault account (and any collections shared with you) — see **Accounts & sharing** below.

## How to use it

**Library (home screen)**: every set, grouped by era, newest first. Search by name. Sets you've started
appear at the top under **My sets**, and the **My collection** panel shows your totals across everything.

**Binder**: click a set to open it as a binder with two facing pages.
- **Tap a card** to mark it owned (full color) or missing (greyed placeholder).
- Tap the small **i** on any card for details: large image, every variant with its price, where the card
  comes from, links to find it on TCGplayer and eBay, condition per copy, and extras.
- It opens like a real binder: page 1 on the right with the inside cover on the left, then pages 2–3, 4–5…
  Turn pages with **Prev / Next**, the arrow keys, or by swiping on a phone. Choose **2×2, 3×3, 4×3 or 4×4**
  pockets per page.
- **Order: card by card** keeps each card's variants side by side; **by section** lays the binder out as the
  main set, then all reverse holos, then special patterns (Poké Ball, Master Ball, Cosmos…), then promos.
- Subsets that come in the same packs are merged into their main set's binder, after the numbered cards:
  Classic Collections (Celebrations, 30th Celebration), Trainer Galleries, Galarian Gallery, Shiny Vaults and the
  Unown Collection.
- Every card the card database lists for a set is already in its binder. **Card not listed?** is only for the
  rare card that isn't: pull in a Black Star promo you keep with this set (with its picture and price), or type in a
  card the database doesn't have yet (with your own price). Added cards go at the back and count in totals and backups.
- **All cards / Cards I have / Cards I'm missing** filters the binder. In the missing view you can sort
  cheapest or most expensive first.
- Search by name or number, and filter by rarity or variant.

**Multiple copies**: click **Add copies** / **Manage copies** to build 1–10 copies of a set and name each
one. The switcher at the top changes between **Copy 1, Copy 2, … and All copies**:
- In a single copy, tapping a card marks it for that copy only.
- In **All copies**, each card shows "3 of 4" and a **Needs 1** badge. Tap it to tick which copies have it.
- Got spares? Add them as **Extras** in the card panel. Card Vault suggests when an extra can fill a gap in
  another copy, and moves it there in one click.

**Value and expenses**: the summary bar shows cards owned, value of what you own, cost to complete, complete
set value, total spent and net gain/loss (green for a gain, red for a loss). Use **Add expense** to log a purchase.
Click **Total spent** to see, edit or delete entries. **Show value history** charts your value over time.
A point is saved each day you refresh prices.

**Prices**: TCGplayer market prices in US dollars, with the date they were last updated. Click
**Refresh prices** in a set, or **Refresh all prices** on the home screen. Prices are cached, so the app
opens fast.

**Shopping list**: every card you're missing in the sets you've started, with quantity needed (a card missing
from 3 copies shows qty 3 and 3× the price), a running total, links, a set filter, **Export CSV** and **Print**.

**Accounts & sharing**: tap **Sign in** (top right) and create an account with your email and a password. Your
collection — cards, copies, sealed products, expenses, your prices and value history — is saved to your account and
updates live on every device you're signed in on (anything already in a browser is added the first time you sign in
there). To share, open the account menu → **Share my collection** → create a link that **Can edit** or **Can view**,
and send it. When they open it and sign in, your collection appears in their account next to their own; switch
between collections with the menu at the top. You can change what someone can do or remove them at any time.

**Backup**: the **Backup** button downloads your whole collection as JSON (complete backup) or CSV (for
Excel/Google Sheets), and imports either one, merging with or replacing what's there. Use it to move to
another device. Your collection saves automatically in this browser, but clearing your browser data erases it,
so export a backup now and then.

## Where the data comes from

- **TCGdex** (api.tcgdex.net): the set list, every card, images, rarities, all variants (including
  Poké Ball / Master Ball reverses, 1st Edition, Shadowless and stamped promos) and TCGplayer market prices.
  It's checked daily, so new sets appear on their own.
- **pokemontcg.io**: fills in a price when TCGdex doesn't have one. These prices can be a few weeks older,
  and the card panel says when a price came from there.
- Digital-only *Pokémon TCG Pocket* sets are left out because they aren't physical cards.
- Some rare printings (event-stamped promos, jumbo cards) have no market price yet. They show "—" and count as $0.

## For developers

```bash
npm install
npm run dev      # local dev server
npm test         # Vitest unit tests
npm run build    # typecheck + production build into dist/
```

- `src/data/`: card data (TCGdex client, variant/price reconciliation, pokemontcg.io gap filler, IndexedDB cache)
- `src/store/`: your collection: state, stats, snapshots, backup, and `persistence.ts`
- `src/components/`: UI
- `src/cloud/`: accounts, sync, merge, sharing

**Local accounts:** Vite does not load `.env.production` during `npm run dev`. Copy `.env.example` to
`.env.local` (or reuse the values from `.env.production`) and set `VITE_ACCOUNTS=on` so sign-in, sync and
sharing work locally. The Supabase URL and publishable key are public by design; row-level security in
`supabase/migrations/` is the access boundary.

**Sealed products & prices:** `public/data/sealed/` and `public/data/prices/` are gitignored and produced by
CI. For a local build or preview that includes sealed UI data, run:

```bash
node scripts/build-sealed.mjs
npm run build   # or: npm run preview after a prior build
```

**Accounts & sync** (`src/cloud/`): Supabase auth + one JSON document per collection, with a version number for
safe concurrent saves (per-set merge on conflict) and Supabase Realtime for live updates. Schema and row-level
security rules are in `supabase/migrations/`. New migrations (for example `004_immutable_collection_keys.sql`)
must be applied to the live Supabase project after merge — shipping the file alone does not change the database.
