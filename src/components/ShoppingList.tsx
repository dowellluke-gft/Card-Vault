import { useMemo, useState } from 'react';
import { useCatalog } from '../lib/useCatalog';
import { useCachedSets } from '../lib/useSetData';
import { href } from '../lib/router';
import { money, todayISO } from '../lib/format';
import { findLinks } from '../lib/cardInfo';
import { download, toCsv } from '../lib/csv';
import {
  dismissShoppingSlot,
  isReadOnly,
  purchaseFirstAvailable,
  setCollectionOf,
  startedSetIds,
  undoPurchase,
  useCollection,
} from '../store/collection';
import { copiesNeeding } from '../store/stats';
import { binderSlots, pageBreakKeys } from '../store/binderSlots';
import { binderLocation, unknownLocation } from '../store/binderLocation';
import { isShoppingDismissed } from '../store/purchase';
import type { Slot } from '../data/types';
import { ExternalIcon, SearchIcon } from './Icons';
import { numberSortParts } from '../data/buildSlots';
import { confirmChange } from '../lib/confirm';
import { showToast } from '../lib/toast';

interface Line {
  setId: string;
  setName: string;
  slot: Slot;
  qty: number;
  copies: string[];
  links: ReturnType<typeof findLinks>;
}

type Sort = 'set' | 'expensive' | 'cheap' | 'rarity' | 'name' | 'number' | 'qty';

/** Broad printing types, so the list can be filtered without dozens of exact variant names. */
const VARIANT_KINDS = [
  ['normal', 'Normal'],
  ['holo', 'Holo'],
  ['reverse', 'Reverse holo'],
  ['pattern', 'Special patterns & foils (Poké Ball, Master Ball, Cosmos…)'],
  ['first', '1st Edition'],
  ['promo', 'Promos & stamped'],
] as const;
type VariantKind = (typeof VARIANT_KINDS)[number][0];

function variantKind(s: Slot): VariantKind {
  const parts = s.variantKey.split('.');
  if (s.promo || s.promoGroup || s.custom) return 'promo';
  if (parts.some((p) => p.startsWith('1st-edition'))) return 'first';
  if (parts.length > 1 && !(parts.length === 2 && parts[1] === 'unlimited')) return 'pattern';
  if (parts[0] === 'reverse') return 'reverse';
  if (parts[0] === 'holo') return 'holo';
  return 'normal';
}

/** Rough rarity ladder (lowest → highest) for "rarest first". Unknown rarities sort by name in the middle. */
const RARITY_RANK = [
  'common', 'uncommon', 'rare', 'rare holo', 'holo rare', 'promo', 'double rare', 'rare holo ex', 'rare holo gx', 'rare holo v',
  'ultra rare', 'illustration rare', 'shiny rare', 'ace spec rare', 'rgb rare', 'shiny ultra rare', 'special illustration rare',
  'secret rare', 'rare rainbow', 'hyper rare', 'mega hyper rare', 'futuristic rare', 'gold rare',
];
const rarityRank = (r: string) => {
  const i = RARITY_RANK.indexOf(r.toLowerCase());
  return i < 0 ? 4.5 : i;
};

export function ShoppingList() {
  const { catalog } = useCatalog();
  const collection = useCollection();
  const started = startedSetIds(collection);
  const cached = useCachedSets(started);
  const [filter, setFilter] = useState('');
  const [copyName, setCopyName] = useState('');
  const [rarity, setRarity] = useState('');
  const [kind, setKind] = useState<VariantKind | ''>('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('set');
  const [maxPrice, setMaxPrice] = useState('');

  const setName = (id: string) => catalog?.sets.find((s) => s.id === id)?.name ?? cached[id]?.name ?? id;

  // Every missing card (before the characteristic filters), so the filter menus only offer what's there.
  const all = useMemo(() => {
    const out: Line[] = [];
    for (const id of started) {
      if (filter && id !== filter) continue;
      const d = cached[id];
      if (!d) continue;
      const sc = setCollectionOf(collection, id);
      for (const slot of binderSlots(d, sc)) {
        if (isShoppingDismissed(sc, slot.key)) continue;
        let need = copiesNeeding(sc, slot);
        // One copy only: list what that copy still needs.
        if (copyName) need = need.filter((c) => c.name === copyName);
        if (!need.length) continue;
        out.push({ setId: id, setName: d.name, slot, qty: need.length, copies: need.map((c) => c.name), links: findLinks(slot, d.name, d.official) });
      }
    }
    return out;
  }, [started.join(','), cached, collection, filter, copyName]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyNames = useMemo(() => {
    const names: string[] = [];
    for (const id of started) {
      if (filter && id !== filter) continue;
      for (const c of setCollectionOf(collection, id).copies) if (!names.includes(c.name)) names.push(c.name);
    }
    return names;
  }, [started.join(','), collection, filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const rarities = useMemo(() => [...new Set(all.map((l) => l.slot.rarity))].sort((a, b) => rarityRank(a) - rarityRank(b) || a.localeCompare(b)), [all]);
  const kinds = useMemo(() => new Set(all.map((l) => variantKind(l.slot))), [all]);

  const lines = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/^#/, '');
    const cap = Number(maxPrice);
    const out = all.filter((l) => {
      if (rarity && l.slot.rarity !== rarity) return false;
      if (kind && variantKind(l.slot) !== kind) return false;
      if (maxPrice && cap > 0 && (l.slot.price == null || l.slot.price > cap)) return false;
      if (needle && !l.slot.name.toLowerCase().includes(needle) && l.slot.localId.toLowerCase().replace(/^0+(?=\d)/, '') !== needle.replace(/^0+(?=\d)/, ''))
        return false;
      return true;
    });
    const byPrice = (dir: number) => (a: Line, b: Line) => {
      if (a.slot.price == null || b.slot.price == null) return a.slot.price == null ? (b.slot.price == null ? 0 : 1) : -1;
      return (a.slot.price - b.slot.price) * dir;
    };
    const byNumber = (a: Line, b: Line) => {
      const [ga, sa, na] = numberSortParts(a.slot.localId);
      const [gb, sb, nb] = numberSortParts(b.slot.localId);
      return ga - gb || (sa < sb ? -1 : sa > sb ? 1 : 0) || na - nb;
    };
    if (sort === 'expensive') out.sort(byPrice(-1));
    else if (sort === 'cheap') out.sort(byPrice(1));
    else if (sort === 'rarity') out.sort((a, b) => rarityRank(b.slot.rarity) - rarityRank(a.slot.rarity) || a.slot.rarity.localeCompare(b.slot.rarity) || byPrice(-1)(a, b));
    else if (sort === 'name') out.sort((a, b) => a.slot.name.localeCompare(b.slot.name) || byNumber(a, b));
    else if (sort === 'number') out.sort((a, b) => byNumber(a, b) || a.setName.localeCompare(b.setName));
    else if (sort === 'qty') out.sort((a, b) => b.qty - a.qty || byPrice(-1)(a, b));
    return out;
  }, [all, rarity, kind, q, sort, maxPrice]);

  const totalQty = lines.reduce((a, l) => a + l.qty, 0);
  const total = lines.reduce((a, l) => a + l.qty * (l.slot.price ?? 0), 0);
  const unpriced = lines.filter((l) => l.slot.price == null).length;
  const notLoaded = started.filter((id) => !cached[id]);

  const exportCsv = () => {
    const rows: (string | number | null)[][] = [['Set', 'Number', 'Card', 'Variant', 'Rarity', 'Qty needed', 'Copies needing it', 'Price (USD)', 'Line total (USD)', 'TCGplayer', 'eBay']];
    for (const l of lines)
      rows.push([l.setName, l.slot.localId, l.slot.name, l.slot.variantLabel, l.slot.rarity, l.qty, l.copies.join('; '), l.slot.price, l.slot.price != null ? +(l.slot.price * l.qty).toFixed(2) : null, l.links.tcgplayer, l.links.ebay]);
    rows.push([]);
    rows.push(['Total', '', '', '', '', totalQty, '', '', +total.toFixed(2)]);
    download(`card-vault-shopping-list-${todayISO()}.csv`, toCsv(rows));
  };

  /**
   * Shopping list is derived from missing owned slots (per copy). Purchasing marks the first
   * free copy as owned, so the line drops naturally — no separate "purchased" flag. A rare
   * shoppingDismissed flag only hides a stale line when every copy already owns the card.
   */
  const onPurchased = async (l: Line) => {
    if (isReadOnly()) return;
    const sc = setCollectionOf(collection, l.setId);
    const slots = binderSlots(cached[l.setId]!, sc);
    const breaks = pageBreakKeys(l.setId, slots, !!cached[l.setId]?.isPromoSet);
    const loc = binderLocation(slots, l.slot.key, collection.settings.layout, breaks) ?? unknownLocation();
    const result = purchaseFirstAvailable({
      setId: l.setId,
      setName: l.setName,
      slotKey: l.slot.key,
      cardName: l.slot.name,
      localId: l.slot.localId,
      variantLabel: l.slot.variantLabel,
      rarity: l.slot.rarity,
      price: l.slot.price,
      page: loc.page || undefined,
      pocket: loc.pocket || undefined,
      locationLabel: loc.label,
    });
    if (!result) {
      const ok = await confirmChange({
        title: 'Already owned in every copy',
        message: `Every copy of ${l.setName} already has #${l.slot.localId} ${l.slot.name} (${l.slot.variantLabel}). Remove it from the shopping list anyway?`,
        confirmLabel: 'Remove from list',
      });
      if (ok) dismissShoppingSlot(l.setId, l.slot.key);
      return;
    }
    showToast({
      message: `Purchased → ${result.copy.name}${loc.page ? ` · ${loc.label}` : ''}`,
      actionLabel: 'Undo',
      onAction: () => undoPurchase(result.groupId),
    });
  };

  if (!started.length) {
    return (
      <div>
        <h1>Shopping list</h1>
        <p className="muted">Nothing here yet. Start a set by marking cards you own — every card you're still missing will show up here.</p>
        <a className="btn primary" href={href.library()}>Go to the library</a>
      </div>
    );
  }

  return (
    <div className="shopping">
      <div className="lib-head">
        <h1>Shopping list</h1>
        <span className="muted small">Every missing card in the sets you've started</span>
        <div className="spacer" />
        <button className="btn" onClick={exportCsv} disabled={!lines.length}>Export CSV</button>
        <button className="btn" onClick={() => window.print()} disabled={!lines.length}>Print</button>
      </div>

      <div className="toolbar card no-print">
        <label className="row small" style={{ gap: 6 }}>
          Set
          <select className="select" value={filter} onChange={(e) => { setFilter(e.target.value); setCopyName(''); }} aria-label="Filter by set">
            <option value="">All started sets ({started.length})</option>
            {started.map((id) => <option key={id} value={id}>{setName(id)}</option>)}
          </select>
        </label>
        <label className="row small" style={{ gap: 6 }}>
          Copy
          <select className="select" value={copyName} onChange={(e) => setCopyName(e.target.value)} aria-label="Filter by copy">
            <option value="">All copies</option>
            {copyNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="row small" style={{ gap: 6 }}>
          Rarity
          <select className="select" value={rarity} onChange={(e) => setRarity(e.target.value)} aria-label="Filter by rarity">
            <option value="">All rarities</option>
            {rarities.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label className="row small" style={{ gap: 6 }}>
          Variant
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as VariantKind | '')} aria-label="Filter by variant">
            <option value="">All variants</option>
            {VARIANT_KINDS.filter(([k]) => kinds.has(k)).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <div className="search" style={{ maxWidth: 220 }}>
          <SearchIcon />
          <input className="input" placeholder="Name or number…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the shopping list" />
        </div>
        <label className="row small" style={{ gap: 6 }}>
          Sort
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort shopping list">
            <option value="set">Set order</option>
            <option value="expensive">Most expensive first</option>
            <option value="cheap">Cheapest first</option>
            <option value="rarity">Rarest first</option>
            <option value="name">Card name (A–Z)</option>
            <option value="number">Card number</option>
            <option value="qty">Most copies needed first</option>
          </select>
        </label>
        <label className="row small" style={{ gap: 6 }}>
          Max price $
          <input className="input" style={{ width: 80 }} inputMode="decimal" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="any" aria-label="Maximum price" />
        </label>
        <div className="spacer" />
        <div className="total-box">
          <span className="muted small">{totalQty.toLocaleString()} cards · running total</span>
          <b>{money(total)}</b>
        </div>
      </div>
      <div className="print-only"><b>Card Vault shopping list</b> — {filter ? setName(filter) : 'all started sets'}{copyName ? ` — ${copyName}` : ''} — {new Date().toLocaleDateString()} — {totalQty} cards, {money(total)}</div>

      {notLoaded.length > 0 && (
        <div className="suggest no-print" style={{ marginBottom: 10 }}>
          Open {notLoaded.map((id) => setName(id)).join(', ')} once to load {notLoaded.length === 1 ? 'its' : 'their'} cards and prices into this list.
        </div>
      )}
      {unpriced > 0 && <p className="muted small">{unpriced} line{unpriced === 1 ? ' has' : 's have'} no market price and count as $0 in the total.</p>}

      <div className="card" style={{ overflowX: 'auto' }}>
        <table className="table shop-table">
          <thead>
            <tr>
              <th>Card</th>
              <th>Set</th>
              <th>Variant</th>
              <th className="num">Qty needed</th>
              <th className="num">Price</th>
              <th className="num">Line total</th>
              <th className="num">Running total</th>
              <th className="no-print">Actions</th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              let running = 0;
              return lines.map((l) => {
                running += l.qty * (l.slot.price ?? 0);
                return (
                  <tr key={l.setId + l.slot.key}>
                    <td>
                      <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                        {l.slot.image && <img className="thumb no-print" src={l.slot.image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <b>#{l.slot.localId} {l.slot.name}</b>
                          <div className="muted small">{l.slot.rarity} · {l.slot.variantLabel}</div>
                          <div className="shop-buy-mobile no-print">
                            <button type="button" className="btn touch accent" disabled={isReadOnly()} onClick={() => onPurchased(l)}>
                              Purchased
                            </button>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td><a href={href.set(l.setId)}>{l.setName}</a></td>
                    <td>{l.slot.variantLabel}</td>
                    <td className="num" title={l.copies.join(', ')}><b>{l.qty}</b>{l.qty > 1 && <div className="muted small">{l.copies.length > 3 ? `${l.copies.length} copies` : l.copies.join(', ')}</div>}</td>
                    <td className="num">{money(l.slot.price)}</td>
                    <td className="num"><b>{l.slot.price != null ? money(l.slot.price * l.qty) : '—'}</b></td>
                    <td className="num muted">{money(running)}</td>
                    <td className="no-print shop-actions">
                      <button type="button" className="btn touch accent" disabled={isReadOnly()} onClick={() => onPurchased(l)}>
                        Purchased
                      </button>
                      <a className="btn small" href={l.links.tcgplayer} target="_blank" rel="noopener noreferrer">TCGplayer <ExternalIcon /></a>
                      <a className="btn small" href={l.links.ebay} target="_blank" rel="noopener noreferrer">eBay <ExternalIcon /></a>
                    </td>
                  </tr>
                );
              });
            })()}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3}><b>Total</b></td>
              <td className="num"><b>{totalQty}</b></td>
              <td />
              <td className="num"><b>{money(total)}</b></td>
              <td />
              <td className="no-print" />
            </tr>
          </tfoot>
        </table>
        {!lines.length && <div className="empty-state" style={{ color: 'var(--ink-3)' }}>🎉 Nothing to buy {filter ? 'for this set' : ''} — complete!</div>}
      </div>
    </div>
  );
}
