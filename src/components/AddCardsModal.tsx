import { useEffect, useMemo, useState } from 'react';
import { useCatalog } from '../lib/useCatalog';
import { resolveCardImage } from '../data/images';
import { td, cardImage, type TdCardBrief } from '../data/tcgdex';
import { customSlot, fetchCardSlots } from '../lib/addedCards';
import { addCardsToSet, removeAddedCard } from '../store/collection';
import type { SetCollection } from '../store/types';
import { money } from '../lib/format';
import { Modal } from './Modal';
import { SearchIcon } from './Icons';

const briefCache = new Map<string, TdCardBrief[]>();

export function AddCardsModal({
  setId,
  setName,
  seriesId,
  sc,
  ownNames,
  onClose,
}: {
  setId: string;
  setName: string;
  seriesId: string;
  sc: SetCollection;
  ownNames: Set<string>;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'promos' | 'custom'>('promos');
  const added = sc.added ?? [];
  const addedCards = [...new Map(added.map((a) => [a.cardId, a])).values()];

  return (
    <Modal title={`Add a card that isn't listed in ${setName}`} onClose={onClose} wide>
      <p className="muted small" style={{ marginTop: 0 }}>
        You don’t need this for normal use — every card the card database lists for this set is already in your binder. Use it only for a
        card that isn’t listed: a Black Star promo you keep with this set, or a card the database doesn’t have yet. It goes at the back of the
        binder and counts in your totals, shopping list and backups.
      </p>
      <div className="seg" role="tablist" style={{ marginBottom: 12 }}>
        <button role="tab" aria-selected={tab === 'promos'} className={tab === 'promos' ? 'on' : ''} onClick={() => setTab('promos')}>
          From promos & other sets
        </button>
        <button role="tab" aria-selected={tab === 'custom'} className={tab === 'custom' ? 'on' : ''} onClick={() => setTab('custom')}>
          Card not in the database
        </button>
      </div>
      {tab === 'promos' ? (
        <PickFromSet setId={setId} seriesId={seriesId} addedIds={new Set(added.map((a) => a.cardId))} ownNames={ownNames} />
      ) : (
        <CustomForm setId={setId} />
      )}
      {addedCards.length > 0 && (
        <>
          <h3 className="dh">Added to this binder ({addedCards.length})</h3>
          <div className="added-list">
            {addedCards.map((a) => (
              <div key={a.cardId} className="added-row">
                <span>
                  <b>#{a.localId} {a.name}</b>{' '}
                  <span className="muted small">{a.custom ? `added by hand · ${a.variantLabel}${a.price != null ? ` · ${money(a.price)}` : ''}` : `from ${a.addedFrom}`}</span>
                </span>
                <button className="btn small ghost danger" onClick={() => removeAddedCard(setId, a.cardId)}>Remove</button>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}

function PickFromSet({ setId, seriesId, addedIds, ownNames }: { setId: string; seriesId: string; addedIds: Set<string>; ownNames: Set<string> }) {
  const { catalog } = useCatalog();
  const sets = catalog?.sets ?? [];
  // Promo sets of the same era first, then all other promo sets, then every other set.
  const options = useMemo(() => {
    const promo = sets.filter((s) => s.isPromoSet);
    const samePromo = promo.filter((s) => s.seriesId === seriesId);
    const otherPromo = promo.filter((s) => s.seriesId !== seriesId).sort((a, b) => b.order - a.order);
    const rest = sets.filter((s) => !s.isPromoSet && s.id !== setId).sort((a, b) => b.order - a.order);
    return { samePromo, otherPromo, rest };
  }, [sets, seriesId, setId]);
  const [source, setSource] = useState(() => options.samePromo[0]?.id ?? options.otherPromo[0]?.id ?? '');
  const [cards, setCards] = useState<TdCardBrief[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [onlyMatching, setOnlyMatching] = useState(false);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const sourceName = sets.find((s) => s.id === source)?.name ?? source;

  useEffect(() => {
    if (!source) return;
    let alive = true;
    setErr(null);
    const hit = briefCache.get(source);
    if (hit) {
      setCards(hit);
      return;
    }
    setCards(null);
    td.set(source)
      .then((s) => {
        briefCache.set(source, s.cards);
        if (alive) setCards(s.cards);
      })
      .catch((e) => alive && setErr(`Couldn't load that set (${(e as Error).message}).`));
    return () => {
      alive = false;
    };
  }, [source]);

  const baseName = (n: string) => n.replace(/\s+(ex|EX|GX|V|VMAX|VSTAR)$/, '').trim().toLowerCase();
  const ownBase = useMemo(() => new Set([...ownNames].map(baseName)), [ownNames]);
  const shown = (cards ?? []).filter((c) => {
    const needle = q.trim().toLowerCase();
    if (needle && !c.name.toLowerCase().includes(needle) && c.localId.toLowerCase() !== needle.replace(/^#/, '')) return false;
    if (onlyMatching && !ownBase.has(baseName(c.name))) return false;
    return true;
  });

  const add = async (c: TdCardBrief) => {
    setBusy((b) => ({ ...b, [c.id]: true }));
    try {
      addCardsToSet(setId, await fetchCardSlots(c.id, sourceName));
    } catch (e) {
      setErr(`Couldn't add ${c.name} (${(e as Error).message}). Try again.`);
    } finally {
      setBusy((b) => ({ ...b, [c.id]: false }));
    }
  };

  return (
    <div>
      <div className="row" style={{ marginBottom: 10 }}>
        <select className="select" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Take cards from">
          {options.samePromo.length > 0 && (
            <optgroup label="Promos from this era">
              {options.samePromo.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </optgroup>
          )}
          <optgroup label="Other promo sets">
            {options.otherPromo.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </optgroup>
          <optgroup label="All other sets">
            {options.rest.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </optgroup>
        </select>
        <div className="search" style={{ maxWidth: 260 }}>
          <SearchIcon />
          <input className="input" placeholder="Name or number…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search cards to add" />
        </div>
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={onlyMatching} onChange={(e) => setOnlyMatching(e.target.checked)} />
          Only Pokémon that appear in this set
        </label>
      </div>
      {err && <div className="error-box" style={{ marginBottom: 8 }}>{err}</div>}
      {!cards && !err && <div className="loading" style={{ padding: 20 }}><div className="spinner" />Loading cards…</div>}
      {cards && (
        <div className="pick-grid">
          {shown.map((c) => {
            const isAdded = addedIds.has(c.id);
            return (
              <div key={c.id} className={`pick ${isAdded ? 'added' : ''}`}>
                <div className="pick-img">
                  <img src={resolveCardImage({ cardId: c.id, image: cardImage(c.image) })} alt="" loading="lazy" />
                </div>
                <div className="pick-name">#{c.localId} {c.name}</div>
                {ownBase.has(baseName(c.name)) && <span className="pill accent" style={{ fontSize: 10.5 }}>In this set</span>}
                {isAdded ? (
                  <button className="btn small" onClick={() => removeAddedCard(setId, c.id)}>✓ Added · Undo</button>
                ) : (
                  <button className="btn small primary" disabled={busy[c.id]} onClick={() => add(c)}>{busy[c.id] ? 'Adding…' : '+ Add'}</button>
                )}
              </div>
            );
          })}
          {!shown.length && <p className="muted">No cards match.</p>}
        </div>
      )}
    </div>
  );
}

function CustomForm({ setId }: { setId: string }) {
  const [f, setF] = useState({ number: '', name: '', variant: '', rarity: '', price: '' });
  const [saved, setSaved] = useState<string | null>(null);
  const price = f.price.trim() ? Number(f.price.replace(/[$,]/g, '')) : null;
  const valid = f.name.trim() && (price == null || (Number.isFinite(price) && price >= 0));
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        addCardsToSet(setId, [customSlot(setId, { ...f, price: price == null ? null : Math.round(price * 100) / 100 })]);
        setSaved(f.name);
        setF({ number: '', name: '', variant: '', rarity: '', price: '' });
      }}
    >
      <p className="muted small" style={{ margin: 0 }}>
        For cards the card database doesn’t list yet (for example special gold cards). There’s no picture or automatic price for these, so
        enter the price yourself if you want it counted.
      </p>
      <div className="form-grid">
        <label>Card number<input className="input" placeholder="e.g. 159 or GOLD-1" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
        <label>Card name *<input className="input" required placeholder="e.g. Pikachu" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label>Version<input className="input" placeholder="e.g. Gold" value={f.variant} onChange={(e) => setF({ ...f, variant: e.target.value })} /></label>
        <label>Rarity<input className="input" placeholder="e.g. Gold Rare" value={f.rarity} onChange={(e) => setF({ ...f, rarity: e.target.value })} /></label>
        <label>Market price (USD)<input className="input" inputMode="decimal" placeholder="optional" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
      </div>
      <div className="row">
        <button type="submit" className="btn primary" disabled={!valid}>Add card</button>
        {saved && <span className="small gain">✓ Added {saved}</span>}
      </div>
    </form>
  );
}
