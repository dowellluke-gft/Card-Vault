import { useMemo, useState } from 'react';
import { useCatalog } from '../lib/useCatalog';
import { useCachedSets } from '../lib/useSetData';
import { href } from '../lib/router';
import { money, todayISO } from '../lib/format';
import { findLinks } from '../lib/cardInfo';
import { download, toCsv } from '../lib/csv';
import { setCollectionOf, startedSetIds, useCollection } from '../store/collection';
import { copiesNeeding } from '../store/stats';
import { binderSlots } from '../store/binderSlots';
import type { Slot } from '../data/types';
import { ExternalIcon } from './Icons';

interface Line {
  setId: string;
  setName: string;
  slot: Slot;
  qty: number;
  copies: string[];
  links: ReturnType<typeof findLinks>;
}

type Sort = 'set' | 'expensive' | 'cheap';

export function ShoppingList() {
  const { catalog } = useCatalog();
  const collection = useCollection();
  const started = startedSetIds(collection);
  const cached = useCachedSets(started);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<Sort>('set');
  const [maxPrice, setMaxPrice] = useState('');

  const setName = (id: string) => catalog?.sets.find((s) => s.id === id)?.name ?? cached[id]?.name ?? id;

  const lines = useMemo(() => {
    const out: Line[] = [];
    for (const id of started) {
      if (filter && id !== filter) continue;
      const d = cached[id];
      if (!d) continue;
      const sc = setCollectionOf(collection, id);
      for (const slot of binderSlots(d, sc)) {
        const need = copiesNeeding(sc, slot);
        if (!need.length) continue;
        out.push({ setId: id, setName: d.name, slot, qty: need.length, copies: need.map((c) => c.name), links: findLinks(slot, d.name, d.official) });
      }
    }
    const cap = Number(maxPrice);
    const capped = maxPrice && cap > 0 ? out.filter((l) => l.slot.price != null && l.slot.price <= cap) : out;
    if (sort !== 'set') {
      const dir = sort === 'cheap' ? 1 : -1;
      capped.sort((a, b) => {
        if (a.slot.price == null || b.slot.price == null) return a.slot.price == null ? (b.slot.price == null ? 0 : 1) : -1;
        return (a.slot.price - b.slot.price) * dir;
      });
    }
    return capped;
  }, [started.join(','), cached, collection, filter, sort, maxPrice]); // eslint-disable-line react-hooks/exhaustive-deps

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
          <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by set">
            <option value="">All started sets ({started.length})</option>
            {started.map((id) => <option key={id} value={id}>{setName(id)}</option>)}
          </select>
        </label>
        <label className="row small" style={{ gap: 6 }}>
          Sort
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort shopping list">
            <option value="set">Set order</option>
            <option value="expensive">Most expensive first</option>
            <option value="cheap">Cheapest first</option>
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
      <div className="print-only"><b>Card Vault shopping list</b> — {filter ? setName(filter) : 'all started sets'} — {new Date().toLocaleDateString()} — {totalQty} cards, {money(total)}</div>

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
              <th className="no-print">Find it</th>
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
                        <div>
                          <b>#{l.slot.localId} {l.slot.name}</b>
                          <div className="muted small">{l.slot.rarity}</div>
                        </div>
                      </div>
                    </td>
                    <td><a href={href.set(l.setId)}>{l.setName}</a></td>
                    <td>{l.slot.variantLabel}</td>
                    <td className="num" title={l.copies.join(', ')}><b>{l.qty}</b>{l.qty > 1 && <div className="muted small">{l.copies.length > 3 ? `${l.copies.length} copies` : l.copies.join(', ')}</div>}</td>
                    <td className="num">{money(l.slot.price)}</td>
                    <td className="num"><b>{l.slot.price != null ? money(l.slot.price * l.qty) : '—'}</b></td>
                    <td className="num muted">{money(running)}</td>
                    <td className="no-print" style={{ whiteSpace: 'nowrap' }}>
                      <a className="btn small" href={l.links.tcgplayer} target="_blank" rel="noopener noreferrer">TCGplayer <ExternalIcon /></a>{' '}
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
