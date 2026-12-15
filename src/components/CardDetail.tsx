import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react';
import type { SetData, Slot } from '../data/types';
import type { SetCollection } from '../store/types';
import { dateLabel, money } from '../lib/format';
import { cardSource, findLinks } from '../lib/cardInfo';
import { cardNavNeighbors } from '../lib/cardNav';
import { isJumboSlot, needsOversizeOverlay } from '../lib/jumbo';
import { useCatalog } from '../lib/useCatalog';
import { ownedCountFor } from '../store/stats';
import { binderSlots } from '../store/binderSlots';
import { removeAddedCard, setMyPrice, useCollection } from '../store/collection';
import { activityForSlot, activityKindLabel } from '../store/activity';
import { PENDING_ART, hiResFor, publicUrl } from '../data/images';
import { Modal } from './Modal';
import { CopiesEditor } from './CopiesEditor';
import { ChevronLeft, ChevronRight, ExternalIcon } from './Icons';
import { OversizeBanner } from './OversizeBanner';
import { YourCardPhoto } from './YourCardPhoto';

export function CardDetail({
  setId,
  data,
  sc,
  slot: initial,
  onClose,
  navSlots,
  onNavigate,
}: {
  setId: string;
  data: SetData;
  sc: SetCollection;
  slot: Slot;
  onClose: () => void;
  /** Ordered list the modal was opened from (binder pockets / filtered list). */
  navSlots?: Slot[];
  onNavigate?: (slot: Slot) => void;
}) {
  const [selectedKey, setSelectedKey] = useState(initial.key);
  const { catalog } = useCatalog();
  const collection = useCollection();
  const seriesId = catalog?.sets.find((s) => s.id === setId)?.seriesId;
  const cardHistory = activityForSlot(collection.activity ?? [], setId, selectedKey);
  const siblings = binderSlots(data, sc).filter((s) => s.cardId === initial.cardId);
  // Always show the latest version of the card (e.g. right after you set your own price).
  const slot = siblings.find((s) => s.key === selectedKey) ?? initial;
  const setSlot = (s: Slot) => setSelectedKey(s.key);
  const links = slot.addedFrom || slot.custom ? findLinks(slot, slot.addedFrom ?? data.name) : findLinks(slot, data.name, data.official);
  const [imgFailed, setImgFailed] = useState(false);
  const [override, setOverride] = useState<string | null>(null);
  const small = publicUrl(slot.image || PENDING_ART);
  // TCGdex pictures end in /low.webp, pokemontcg.io ones in .png, TCGplayer ones in _200w.jpg.
  const big = hiResFor(slot, small);
  // Show the small image straight away, then swap in the sharp one once it has downloaded.
  const [hiLoaded, setHiLoaded] = useState<string | null>(null);
  useEffect(() => {
    setOverride(null);
    if (!big || big === small) return;
    const img = new Image();
    img.onload = () => setHiLoaded(big);
    img.src = big;
    return () => {
      img.onload = null;
    };
  }, [big, small]);
  const pending = publicUrl(PENDING_ART);
  const shown = override ?? (hiLoaded === big ? big : small);

  // When the parent navigates to another pocket, reset variant + image state.
  useEffect(() => {
    setSelectedKey(initial.key);
    setImgFailed(false);
    setHiLoaded(null);
  }, [initial.key]);

  // Prefer the displayed variant's place in the list; fall back to the opened pocket.
  const navKey = navSlots?.some((s) => s.key === slot.key) ? slot.key : initial.key;
  const nav = navSlots && navSlots.length > 0 ? cardNavNeighbors(navSlots, navKey) : null;
  const canNav = !!(nav && onNavigate);

  const go = useCallback(
    (dir: -1 | 1) => {
      if (!onNavigate || !navSlots?.length) return;
      const { prev, next } = cardNavNeighbors(navSlots, navKey);
      const target = dir < 0 ? prev : next;
      if (!target) return;
      // Commit any in-progress "My price" edit before swapping cards.
      (document.activeElement as HTMLElement | null)?.blur?.();
      onNavigate(target);
    },
    [navSlots, navKey, onNavigate],
  );

  useEffect(() => {
    if (!canNav) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
      if (t instanceof HTMLElement && t.isContentEditable) return;
      e.preventDefault();
      go(e.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canNav, go]);

  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const onCardTouchStart = (e: TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t) return;
    touchStart.current = { x: t.clientX, y: t.clientY };
  };
  const onCardTouchEnd = (e: TouchEvent) => {
    if (!canNav || !touchStart.current) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - touchStart.current.x;
    const dy = t.clientY - touchStart.current.y;
    touchStart.current = null;
    // Horizontal swipe with clear intent; ignore mostly-vertical gestures (scrolling).
    if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy)) return;
    go(dx < 0 ? 1 : -1);
  };

  const headerActions = canNav ? (
    <div className="modal-nav">
      <button
        type="button"
        className="modal-nav-btn"
        onClick={() => go(-1)}
        disabled={!nav!.canPrev}
        aria-label="Previous card"
      >
        <ChevronLeft />
      </button>
      <button
        type="button"
        className="modal-nav-btn"
        onClick={() => go(1)}
        disabled={!nav!.canNext}
        aria-label="Next card"
      >
        <ChevronRight />
      </button>
    </div>
  ) : undefined;

  return (
    <Modal title={`#${slot.localId} ${slot.name}`} onClose={onClose} wide headerActions={headerActions}>
      <div className="detail">
        <div
          className="detail-img"
          onTouchStart={canNav ? onCardTouchStart : undefined}
          onTouchEnd={canNav ? onCardTouchEnd : undefined}
        >
          {shown && !imgFailed ? (
            <div className="detail-art">
              <img
                src={shown}
                alt={`${slot.name} card`}
                onError={() => {
                  if (shown !== pending) setOverride(pending);
                  else setImgFailed(true);
                }}
                style={{ aspectRatio: '63 / 88', background: '#e3e6eb' }}
              />
              {needsOversizeOverlay(slot) && (
                <div className="oversize-banner-layer">
                  <OversizeBanner />
                </div>
              )}
            </div>
          ) : (
            <div className={`pocket missing${isJumboSlot(slot) ? ' jumbo' : ''}`} style={{ cursor: 'default' }}>
              <div className="art" />
              <div className="placeholder"><span className="num">#{slot.localId}</span><span className="nm">{slot.name}</span></div>
              {needsOversizeOverlay(slot) && (
                <div className="oversize-banner-layer">
                  <OversizeBanner />
                </div>
              )}
            </div>
          )}
          {slot.illustrator && <div className="muted small" style={{ marginTop: 8, textAlign: 'center' }}>Illustrated by {slot.illustrator}</div>}
        </div>
        <div className="detail-body">
          <div className="row" style={{ marginBottom: 10 }}>
            <span className="pill">{data.name}</span>
            <span className="pill">{slot.rarity}</span>
            {slot.promo && <span className="pill accent">Promo</span>}
            {isJumboSlot(slot) && <span className="pill accent">Oversized</span>}
            {slot.subset && <span className="pill accent">{slot.subset}</span>}
          </div>

          <h3 className="dh">Variants & market prices</h3>
          <table className="table">
            <thead>
              <tr><th>Variant</th><th className="num">Price</th><th className="num">You have</th></tr>
            </thead>
            <tbody>
              {siblings.map((s) => (
                <tr key={s.key} className={s.key === slot.key ? 'sel' : ''} onClick={() => setSlot(s)} style={{ cursor: 'pointer' }}>
                  <td>{s.key === slot.key ? <b>{s.variantLabel}</b> : <span className="linkish">{s.variantLabel}</span>}</td>
                  <td className="num">
                    {s.price != null ? <b>{s.priceSource === 'mine' ? '★ ' : ''}{money(s.price)}</b> : <span className="muted">no price</span>}
                  </td>
                  <td className="num">{ownedCountFor(sc, s.key)} of {sc.copies.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="muted small" style={{ marginTop: 4 }}>
            {slot.priceSource === 'mine'
              ? `★ Your price for ${slot.variantLabel}. Market price: ${slot.marketPrice != null ? money(slot.marketPrice) : 'none published'}.`
              : slot.price != null
              ? `Price for ${slot.variantLabel}: updated ${dateLabel(slot.priceDate)}${slot.priceSource === 'pokemontcg' ? ' (via pokemontcg.io — may be less current)' : slot.priceSource === 'tcgplayer' ? ' (from TCGplayer’s daily price data)' : ''}.`
              : 'No market price is published for this variant yet.'}
          </div>

          <MyPrice
            key={slot.key}
            current={sc.myPrices?.[slot.key]}
            hasMarket={slot.priceSource !== 'mine' ? slot.price != null : slot.marketPrice != null}
            onSave={(v) =>
              setMyPrice(setId, slot.key, v, {
                setName: data.name,
                cardName: slot.name,
                localId: slot.localId,
                variantLabel: slot.variantLabel,
                rarity: slot.rarity,
              })
            }
          />

          {slot.inferred && (
            <p className="suggest small" style={{ marginTop: 8 }}>
              The card database hasn’t listed this {slot.variantLabel.toLowerCase()} yet, but nearly every {slot.rarity.toLowerCase()} card in this
              set has one, so it’s included. Its price appears once the database adds it.
            </p>
          )}

          <h3 className="dh">Where it comes from</h3>
          {(slot.custom
            ? ['You added this card by hand because it isn’t in the card database. The price shown is the one you entered.']
            : slot.promoSource
              ? [
                  `${slot.promoSource}. It's numbered ${slot.localId} in the ${slot.addedFrom}.`,
                  ...(slot.placeholder
                    ? ['The card database hasn’t added this promo yet, so there’s no picture or price for now. They’ll appear automatically after a price refresh once it’s added — anything you’ve marked stays marked.']
                    : []),
                ]
              : slot.addedFrom
              ? [`Added to this binder from ${slot.addedFrom}.`, ...cardSource(slot, { id: slot.cardId, name: slot.addedFrom, isPromoSet: /promo/i.test(slot.addedFrom) })]
              : cardSource(slot, data, seriesId)
          ).map((t, i) => (
            <p key={i} className="source">{t}</p>
          ))}

          <h3 className="dh">Find it</h3>
          <div className="row">
            <a className="btn" href={links.tcgplayer} target="_blank" rel="noopener noreferrer">TCGplayer <ExternalIcon /></a>
            <a className="btn" href={links.ebay} target="_blank" rel="noopener noreferrer">eBay <ExternalIcon /></a>
            {slot.tcgplayerProductId && (
              <a className="btn small ghost" href={links.tcgplayerSearch} target="_blank" rel="noopener noreferrer">TCGplayer search <ExternalIcon /></a>
            )}
          </div>

          <YourCardPhoto
            setId={setId}
            slotKey={slot.key}
            cardName={slot.name}
            setName={data.name}
            localId={slot.localId}
            variantLabel={slot.variantLabel}
          />

          <h3 className="dh">Your copies — {slot.variantLabel}</h3>
          <CopiesEditor setId={setId} setName={data.name} sc={sc} slot={slot} />

          <h3 className="dh">Activity for this card</h3>
          {cardHistory.length === 0 ? (
            <p className="muted small">Nothing logged for this variant yet — adds, purchases, removals and price edits show up here.</p>
          ) : (
            <ul className="card-activity">
              {cardHistory.slice(0, 40).map((e) => (
                <li key={e.id}>
                  <div className="card-activity-main">
                    <b>{activityKindLabel(e.kind)}</b>
                    {e.copyName && <span className="muted"> · {e.copyName}</span>}
                    {e.note && <span className="muted"> · {e.note}</span>}
                    {e.locationLabel && <div className="muted small">{e.locationLabel}</div>}
                  </div>
                  <time className="muted small" dateTime={new Date(e.at).toISOString()}>
                    {new Date(e.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                  </time>
                </li>
              ))}
            </ul>
          )}

          {sc.added?.some((a) => a.cardId === slot.cardId) && (
            <div className="row" style={{ marginTop: 12 }}>
              <button
                className="btn small ghost danger"
                onClick={() => {
                  if (confirm(`Remove ${slot.name} from this binder? Its owned marks will be removed too.`)) {
                    removeAddedCard(setId, slot.cardId);
                    onClose();
                  }
                }}
              >
                Remove from this binder
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Your own value for a card — used instead of the market price everywhere in the app. */
function MyPrice({ current, hasMarket, onSave }: { current: number | undefined; hasMarket: boolean; onSave: (v: number | null) => void }) {
  const [text, setText] = useState(current != null ? String(current) : '');
  const value = text.trim() ? Number(text.replace(/[$,\s]/g, '')) : null;
  const valid = value == null || (Number.isFinite(value) && value >= 0);
  const changed = (value ?? undefined) !== current;
  const commit = () => {
    if (valid && changed) onSave(value);
  };
  return (
    <form
      className="my-price"
      onSubmit={(e) => {
        e.preventDefault();
        commit();
      }}
    >
      <label htmlFor="myprice">
        <b>My price</b>{' '}
        <span className="muted small">{hasMarket ? 'use your own value instead of the market price' : 'no market price — enter what it’s worth to you'}</span>
      </label>
      <div className="row" style={{ gap: 6 }}>
        <span className="muted">$</span>
        <input
          id="myprice"
          className="input"
          style={{ width: 110 }}
          inputMode="decimal"
          placeholder="e.g. 25.00"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
        />
        <button className="btn small primary" type="submit" disabled={!valid || !changed}>Save</button>
        {current != null && (
          <button className="btn small ghost" type="button" onClick={() => { setText(''); onSave(null); }}>
            Clear{hasMarket ? ' (use market price)' : ''}
          </button>
        )}
      </div>
    </form>
  );
}
