import { useMemo, useState } from 'react';
import { SEALED_KIND_ORDER, sealedKind, type SealedData, type SealedProduct } from '../data/sealed';
import { addCustomSealed, removeCustomSealed, setSealedQty, updateCustomSealed } from '../store/collection';
import { sealedStats } from '../store/stats';
import type { SetCollection } from '../store/types';
import { dateLabel, money } from '../lib/format';
import { ExternalIcon, SearchIcon } from './Icons';

function Qty({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="qty" aria-label={`How many ${label} you own`}>
      <button className="btn small" aria-label={`One fewer ${label}`} disabled={!value} onClick={() => onChange(value - 1)}>−</button>
      <input
        className="input"
        inputMode="numeric"
        value={value}
        aria-label={`Quantity of ${label}`}
        onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')))}
      />
      <button className="btn small" aria-label={`One more ${label}`} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

function ProductImage({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  return <div className="sealed-img">{src && !failed ? <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} /> : <span>📦</span>}</div>;
}

export function SealedPanel({ setId, setName, sc, data }: { setId: string; setName: string; sc: SetCollection; data: SealedData | null | undefined }) {
  const [q, setQ] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [hideCases, setHideCases] = useState(true);
  const [custom, setCustom] = useState({ name: '', price: '' });
  const st = sealedStats(sc, data?.products);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (data?.products ?? []).filter((p) => {
      const qty = sc.sealed?.[String(p.id)] ?? 0;
      if (ownedOnly && !qty) return false;
      if (needle && !p.name.toLowerCase().includes(needle)) return false;
      if (hideCases && !qty && (sealedKind(p.name) === 'Cases' || sealedKind(p.name) === 'Displays')) return false;
      return true;
    });
    const byKind = new Map<string, SealedProduct[]>();
    for (const p of list) {
      const k = sealedKind(p.name);
      byKind.set(k, [...(byKind.get(k) ?? []), p]);
    }
    return SEALED_KIND_ORDER.filter((k) => byKind.has(k)).map((k) => ({
      kind: k,
      products: byKind.get(k)!.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity)),
    }));
  }, [data, q, ownedOnly, hideCases, sc.sealed]);

  const customPrice = custom.price.trim() ? Number(custom.price.replace(/[$,]/g, '')) : null;
  const customValid = custom.name.trim() && (customPrice == null || (Number.isFinite(customPrice) && customPrice >= 0));

  return (
    <div className="sealed">
      <div className="toolbar card">
        <div className="sealed-total">
          <span className="muted small">Sealed you own</span>
          <b>{st.items} {st.items === 1 ? 'item' : 'items'} · {money(st.value)}</b>
        </div>
        <div className="search">
          <SearchIcon />
          <input className="input" placeholder="Search products…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search sealed products" />
        </div>
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={ownedOnly} onChange={(e) => setOwnedOnly(e.target.checked)} /> Only what I own
        </label>
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={!hideCases} onChange={(e) => setHideCases(!e.target.checked)} /> Show cases & displays
        </label>
        <div className="spacer" />
        {data && <span className="muted small">TCGplayer market prices · updated {dateLabel(data.updatedAt)}</span>}
      </div>

      {data === undefined && <div className="loading"><div className="spinner" />Loading sealed products…</div>}
      {data === null && (
        <p className="muted">
          No sealed product list is available for {setName} yet. You can still add what you own below.
        </p>
      )}

      {groups.map((g) => (
        <section key={g.kind} className="sealed-group">
          <h3 className="dh">{g.kind}</h3>
          <div className="sealed-grid">
            {g.products.map((p) => {
              const qty = sc.sealed?.[String(p.id)] ?? 0;
              return (
                <div key={p.id} className={`sealed-item card ${qty ? 'owned' : ''}`}>
                  <ProductImage src={p.image} />
                  <div className="sealed-body">
                    <div className="sealed-name">{p.name.replace(new RegExp(`^${setName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'i'), '') || p.name}</div>
                    <div className="row" style={{ gap: 8 }}>
                      <b>{money(p.price)}</b>
                      {p.url && (
                        <a className="small" href={p.url} target="_blank" rel="noopener noreferrer">TCGplayer <ExternalIcon /></a>
                      )}
                    </div>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <Qty value={qty} label={p.name} onChange={(n) => setSealedQty(setId, String(p.id), n, { name: p.name, setName })} />
                      {qty > 0 && p.price != null && <span className="small muted">= {money(qty * p.price)}</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {data && !groups.length && <p className="muted">No products match.</p>}

      <section className="sealed-group">
        <h3 className="dh">Added by you</h3>
        {(sc.sealedCustom ?? []).length > 0 && (
          <div className="sealed-grid">
            {(sc.sealedCustom ?? []).map((c) => (
              <div key={c.id} className={`sealed-item card ${c.qty ? 'owned' : ''}`}>
                <ProductImage />
                <div className="sealed-body">
                  <div className="sealed-name">{c.name}</div>
                  <b>{c.price != null ? money(c.price) : 'No price'}</b>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <Qty value={c.qty} label={c.name} onChange={(n) => updateCustomSealed(setId, c.id, { qty: Math.max(0, n) }, { setName })} />
                    <button className="btn small ghost danger" onClick={() => removeCustomSealed(setId, c.id, { setName })}>Remove</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        <form
          className="row"
          style={{ marginTop: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!customValid) return;
            addCustomSealed(setId, { name: custom.name.trim(), price: customPrice == null ? null : Math.round(customPrice * 100) / 100, qty: 1 }, { setName });
            setCustom({ name: '', price: '' });
          }}
        >
          <input className="input" style={{ flex: '1 1 220px' }} placeholder="Product not listed? e.g. Pokémon Center bundle" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} aria-label="Product name" />
          <input className="input" style={{ width: 130 }} inputMode="decimal" placeholder="Value (USD)" value={custom.price} onChange={(e) => setCustom({ ...custom, price: e.target.value })} aria-label="Product value" />
          <button className="btn" type="submit" disabled={!customValid}>Add product</button>
        </form>
      </section>
    </div>
  );
}
