import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useCatalog } from '../lib/useCatalog';
import { useSetData } from '../lib/useSetData';
import { href } from '../lib/router';
import { year } from '../lib/format';
import { applyExtraToCopy, getState, setOwnedMany, setBinderOrder, setCollectionOf, setLayout, toggleOwned, useCollection } from '../store/collection';
import { LAYOUTS, type BinderOrder, type Layout } from '../store/types';
import { pageBreakKeys, backGroups, binderSlots } from '../store/binderSlots';
import { binderLocation } from '../store/binderLocation';
import type { ActivityCardMeta } from '../store/activity';
import { BackOfBinderModal } from './BackOfBinderModal';
import { AddCardsModal } from './AddCardsModal';
import { SealedPanel } from './SealedPanel';
import { confirmChange, setConfirmChanges, useConfirmChanges } from '../lib/confirm';
import {
  celebrateOwned,
  setCelebrationsEnabled,
  useCelebrationsEnabled,
  type CelebrateOrigin,
} from '../lib/celebration';
import { setAiIdentifyEnabled, useAiIdentifyEnabled } from '../lib/aiIdentify';
import { sortSlotsForList } from '../lib/collectionList';
import { setCollectionViewMode, useCollectionViewMode } from '../lib/collectionView';
import { useSealed } from '../lib/useSealed';
import { takeBinderJump } from '../lib/binderJump';
import { ALL, BULK, defaultCopyView, ownedCountFor, resolveCopyView, type CopyView } from '../store/stats';
import { bulkQtyBySlot } from '../lib/spares';
import type { Slot } from '../data/types';
import { BackIcon } from './Icons';
import { SetLogo } from './SetLogo';
import { BinderSpread } from './BinderSpread';
import { CollectionList, CollectionListRow } from './CollectionList';
import { Pocket } from './Pocket';
import { CopySwitcher, ManageCopies } from './CopyControls';
import { BinderColorPicker } from './BinderColorPicker';
import { CopiesEditor } from './CopiesEditor';
import { SetBulkPanel } from './SetBulkPanel';
import { CardDetail } from './CardDetail';
import { Modal } from './Modal';
import { SummaryBar } from './SummaryBar';
import { BinderSearch } from './search/BinderSearch';
import { binderAccentStyle, binderShellVars } from '../lib/binderColor';

type Show = 'all' | 'have' | 'missing';
type Sort = 'set' | 'cheap' | 'expensive';

/** Remembers your last view of each set for this browser session. */
function useSessionState<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next: T) => {
      setV(next);
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [key],
  );
  return [v, set];
}

export function Binder({ setId }: { setId: string }) {
  const { catalog } = useCatalog();
  const summary = catalog?.sets.find((s) => s.id === setId);
  const setState = useSetData(summary);
  const { data, loading, progress, error } = setState;
  const collection = useCollection();
  const sc = setCollectionOf(collection, setId);
  const layout = collection.settings.layout;

  // Every open lands on All copies for multi-copy sets. A previous sessionStorage pick
  // (cv:view:…) must not override that — mid-visit switches stay in React state only.
  const [viewRaw, setView] = useState<CopyView>(() => defaultCopyView(sc));
  const view = resolveCopyView(viewRaw, sc);
  const [show, setShow] = useSessionState<Show>(`cv:show:${setId}`, 'all');
  const [sort, setSort] = useSessionState<Sort>(`cv:sort:${setId}`, 'set');
  const [tab, setTab] = useSessionState<'cards' | 'sealed'>(`cv:tab:${setId}`, 'cards');
  const [highlightMissing, setHighlightMissing] = useSessionState<boolean>(`cv:hl-missing:${setId}`, true);
  const celebrationsOn = useCelebrationsEnabled();
  const aiIdentifyOn = useAiIdentifyEnabled();
  const viewMode = useCollectionViewMode();
  const sealed = useSealed(setId);
  const [rarity, setRarity] = useState('');
  const [variant, setVariant] = useState('');
  const [manage, setManage] = useState(false);
  const [panelSlot, setPanelSlot] = useState<Slot | null>(null);
  const [detailSlot, setDetailSlot] = useState<Slot | null>(null);
  const [showExtras, setShowExtras] = useState(false);
  const [focusSlotKey, setFocusSlotKey] = useState<string | null>(null);
  const [highlightSlotKey, setHighlightSlotKey] = useState<string | null>(null);
  const [sealedFocusId, setSealedFocusId] = useState<string | null>(null);

  useEffect(() => {
    if (viewRaw !== view) setView(view);
  }, [viewRaw, view, setView]);

  const order = collection.settings.order ?? 'card';
  const all = useMemo(() => (data ? binderSlots(data, sc, order) : []), [data, sc, order]);
  const rarities = useMemo(() => [...new Set(all.map((s) => s.rarity))].sort(), [all]);
  const variants = useMemo(() => [...new Set(all.map((s) => s.variantLabel))].sort(), [all]);
  const [adding, setAdding] = useState(false);
  const [arranging, setArranging] = useState(false);
  const askFirst = useConfirmChanges();
  const backGroupCount = useMemo(() => (data ? backGroups(data, sc).length : 0), [data, sc]);

  // Deep link / global search: land on a card or sealed product once set data is ready.
  useEffect(() => {
    if (!data) return;
    const jump = takeBinderJump(setId);
    if (!jump) return;
    if (jump.tab === 'sealed') {
      setTab('sealed');
      setSealedFocusId(jump.sealedId);
      return;
    }
    setTab('cards');
    setShow('all');
    setRarity('');
    setVariant('');
    setFocusSlotKey(jump.slotKey);
    setHighlightSlotKey(jump.slotKey);
  }, [data, setId, setTab, setShow]);

  useEffect(() => {
    if (!highlightSlotKey) return;
    const t = window.setTimeout(() => setHighlightSlotKey(null), 3200);
    return () => window.clearTimeout(t);
  }, [highlightSlotKey]);

  const jumpToSlot = useCallback(
    (slot: Slot) => {
      // Ensure the pocket is visible in the current filter set.
      setShow('all');
      setRarity('');
      setVariant('');
      setFocusSlotKey(null);
      setHighlightSlotKey(slot.key);
      // Clear then set so BinderSpread can re-jump to the same key.
      queueMicrotask(() => setFocusSlotKey(slot.key));
    },
    [setShow],
  );

  const bulkByKey = useMemo(() => bulkQtyBySlot(collection.bulk, setId), [collection.bulk, setId]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const total = view === ALL || view === BULK ? sc.copies.length : 1;
    const haveOf = (s: Slot) =>
      view === ALL || view === BULK ? ownedCountFor(sc, s.key) : sc.owned[view]?.[s.key] ? 1 : 0;
    const spareOf = (s: Slot) => (sc.extras[s.key] ?? 0) + (bulkByKey.get(s.key) ?? 0);
    const out = all.filter((s) => {
      if (rarity && s.rarity !== rarity) return false;
      if (variant && s.variantLabel !== variant) return false;
      // Bulk tab: only printings with binder extras and/or scanned bulk.
      if (view === BULK) return spareOf(s) > 0;
      if (show === 'have') {
        // All copies treats bulk/extras as owned spares so they appear with binder cards.
        if (view === ALL) return haveOf(s) > 0 || spareOf(s) > 0;
        return haveOf(s) > 0;
      }
      // In "All copies", missing = at least one copy still needs it.
      if (show === 'missing' && haveOf(s) >= total) return false;
      return true;
    });
    // List view: number order by default; missing can still sort by price.
    if (viewMode === 'list') {
      return sortSlotsForList(out, show === 'missing' ? sort : 'set');
    }
    if (show === 'missing' && sort !== 'set') {
      const dir = sort === 'cheap' ? 1 : -1;
      out.sort((a, b) => {
        // unknown prices always last
        if (a.price == null || b.price == null) return a.price == null ? (b.price == null ? 0 : 1) : -1;
        return (a.price - b.price) * dir;
      });
    }
    return out;
  }, [data, all, rarity, variant, show, sort, view, viewMode, sc, bulkByKey]);

  // Page breaks for the full binder (search locations) vs the filtered spread.
  const fullBreaks = useMemo(
    () => (data && order === 'card' ? pageBreakKeys(data.id, all, data.isPromoSet) : undefined),
    [data, order, all],
  );
  // A guide-style binder starts its promos on a fresh page — only when showing every pocket in binder order.
  const breaks = useMemo(
    () => (filtered.length === all.length ? fullBreaks : undefined),
    [filtered.length, all.length, fullBreaks],
  );

  // Extras that could fill a gap in another copy.
  const extraSuggestions = useMemo(() => {
    if (!data) return [];
    return all
      .filter((s) => (sc.extras[s.key] ?? 0) > 0)
      .map((s) => ({ slot: s, missing: sc.copies.filter((c) => !sc.owned[c.id]?.[s.key]) }))
      .filter((x) => x.missing.length > 0);
  }, [data, all, sc]);

  const setDisplayName = summary?.name ?? setId;
  const slotMeta = useCallback(
    (slot: Slot): ActivityCardMeta => {
      const loc = binderLocation(all, slot.key, layout, breaks);
      return {
        setName: setDisplayName,
        cardName: slot.name,
        localId: slot.localId,
        variantLabel: slot.variantLabel,
        rarity: slot.rarity,
        price: slot.price,
        page: loc?.page,
        pocket: loc?.pocket,
        locationLabel: loc?.label,
      };
    },
    [all, layout, breaks, setDisplayName],
  );

  const onClick = useCallback(
    async (slot: Slot, origin?: CelebrateOrigin | null) => {
      if (view === ALL || view === BULK) return setPanelSlot(slot);
      const has = !!getState().sets[setId]?.owned[view]?.[slot.key];
      const copyName = getState().sets[setId]?.copies.find((c) => c.id === view)?.name ?? 'this copy';
      const ok = await confirmChange(
        has
          ? { title: 'Remove this card?', message: `Remove #${slot.localId} ${slot.name} (${slot.variantLabel}) from ${copyName}?`, confirmLabel: 'Remove', danger: true }
          : { title: 'Add this card?', message: `Add #${slot.localId} ${slot.name} (${slot.variantLabel}) to ${copyName}? It will be marked Near Mint.`, confirmLabel: 'Add card' },
      );
      if (!ok) return;
      toggleOwned(setId, view, slot.key, slotMeta(slot));
      if (!has) celebrateOwned({ price: slot.price, origin });
    },
    [setId, view, slotMeta],
  );
  const onToggleCopy = useCallback(
    async (slot: Slot, copyId: string, origin?: CelebrateOrigin | null) => {
      const scNow = getState().sets[setId];
      const copyName = scNow?.copies.find((c) => c.id === copyId)?.name ?? 'this copy';
      const has = !!scNow?.owned[copyId]?.[slot.key];
      const ok = await confirmChange(
        has
          ? { title: 'Remove this card?', message: `Remove #${slot.localId} ${slot.name} (${slot.variantLabel}) from ${copyName}?`, confirmLabel: 'Remove', danger: true }
          : { title: 'Add this card?', message: `Add #${slot.localId} ${slot.name} (${slot.variantLabel}) to ${copyName}? It will be marked Near Mint.`, confirmLabel: 'Add card' },
      );
      if (!ok) return;
      toggleOwned(setId, copyId, slot.key, slotMeta(slot));
      if (!has) celebrateOwned({ price: slot.price, origin });
    },
    [setId, slotMeta],
  );
  const onInfo = useCallback((slot: Slot) => setDetailSlot(slot), []);

  if (!catalog) return <div className="loading"><div className="spinner" />Loading…</div>;
  if (!summary) return <div className="error-box">That set wasn't found. <a href={href.library()}>Back to the library</a></div>;

  const currentCopyName =
    view === ALL ? 'All copies' : view === BULK ? 'Bulk / extras' : sc.copies.find((c) => c.id === view)?.name;
  const shell = binderShellVars(sc.binderColor);
  const headAccent = binderAccentStyle(sc.binderColor);

  return (
    <div>
      <div
        className={['binder-head', shell ? 'has-binder-color' : ''].filter(Boolean).join(' ')}
        style={headAccent as CSSProperties | undefined}
      >
        <a className="btn ghost" href={href.library()}><BackIcon /> Library</a>
        <SetLogo src={summary.logo} name={summary.name} />
        <div className="binder-title">
          <h1>{summary.name}</h1>
          <span className="muted small">
            {summary.seriesName}
            {data?.releaseDate || summary.releaseDate ? ` · ${year(data?.releaseDate ?? summary.releaseDate)}` : ''}
            {data
              ? ` · ${data.total} cards${
                  data.subsets?.some((x) => !x.optional)
                    ? ` (incl. ${data.subsets.filter((x) => !x.optional).map((x) => `${x.count} ${x.name}`).join(', ')})`
                    : ''
                } · ${all.length} slots incl. all variants`
              : ''}
            {sc.added?.length ? ` (${new Set(sc.added.map((a) => a.cardId)).size} added by you)` : ''}
          </span>
        </div>
        <div className="spacer" />
        <div className="row binder-head-actions" style={{ gap: 8, flexWrap: 'wrap' }}>
          <CopySwitcher sc={sc} view={view} onChange={setView} onManage={() => setManage(true)} />
          <BinderColorPicker setId={setId} color={sc.binderColor} />
        </div>
      </div>

      {loading && (
        <div className="loading">
          <div className="spinner" />
          <div>{progress?.label ?? 'Loading cards…'}</div>
          {progress && progress.total > 1 && (
            <div className="progress" style={{ width: 240 }}><div style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
          )}
          <div className="muted small">First time only — this set is saved on your device after this.</div>
        </div>
      )}
      {error && (
        <div className="error-box row" style={{ marginBottom: 10 }}>
          <span style={{ flex: 1 }}>{error}</span>
          {!data && <button className="btn small" onClick={setState.retry}>Try again</button>}
        </div>
      )}

      {data && (
        <>
          <SummaryBar setId={setId} data={data} sc={sc} view={view} setState={setState} sealed={sealed} />

          <div className="seg view-tabs" role="tablist" aria-label="Cards or sealed products">
            <button role="tab" aria-selected={tab === 'cards'} className={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>
              Cards
            </button>
            <button role="tab" aria-selected={tab === 'sealed'} className={tab === 'sealed' ? 'on' : ''} onClick={() => setTab('sealed')}>
              Sealed products{sealed?.products.length ? ` (${sealed.products.length})` : ''}
            </button>
          </div>

          {tab === 'sealed' ? (
            <SealedPanel
              setId={setId}
              setName={summary.name}
              sc={sc}
              data={sealed}
              focusProductId={sealedFocusId}
              onFocusConsumed={() => setSealedFocusId(null)}
            />
          ) : (
          <>
          <div className="toolbar card">
            <div className="seg" role="group" aria-label="Collection view">
              <button
                type="button"
                className={viewMode === 'binder' ? 'on' : ''}
                aria-pressed={viewMode === 'binder'}
                onClick={() => setCollectionViewMode('binder')}
              >
                Binder
              </button>
              <button
                type="button"
                className={viewMode === 'list' ? 'on' : ''}
                aria-pressed={viewMode === 'list'}
                onClick={() => setCollectionViewMode('list')}
              >
                List
              </button>
            </div>
            {view !== BULK && (
              <div className="seg" role="group" aria-label="Show cards">
                <button className={show === 'all' ? 'on' : ''} onClick={() => setShow('all')}>All</button>
                <button className={show === 'have' ? 'on' : ''} onClick={() => setShow('have')}>Owned</button>
                <button className={show === 'missing' ? 'on' : ''} onClick={() => setShow('missing')}>Missing</button>
              </div>
            )}
            {view !== BULK && show === 'missing' && (
              <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort missing cards">
                <option value="set">{viewMode === 'list' ? 'Number order' : 'Set order'}</option>
                <option value="cheap">Cheapest first</option>
                <option value="expensive">Most expensive first</option>
              </select>
            )}
            <BinderSearch
              slots={view === BULK ? filtered : all}
              sc={sc}
              view={view}
              layout={layout}
              breakBefore={fullBreaks}
              onJump={jumpToSlot}
            />
            <select className="select" value={rarity} onChange={(e) => setRarity(e.target.value)} aria-label="Filter by rarity">
              <option value="">All rarities</option>
              {rarities.map((r) => <option key={r}>{r}</option>)}
            </select>
            <select className="select" value={variant} onChange={(e) => setVariant(e.target.value)} aria-label="Filter by variant">
              <option value="">All variants</option>
              {variants.map((v) => <option key={v}>{v}</option>)}
            </select>
            <div className="spacer" />
            {backGroupCount >= 1 && (
              <button className="btn small" onClick={() => setArranging(true)} title="Put subsets and promo groups in the same order as your real binder">
                Back of binder ({backGroupCount})
              </button>
            )}
            <button
              className="btn small ghost"
              onClick={() => setAdding(true)}
              title="Every card listed for this set is already in the binder. Use this only for a card that isn't listed (e.g. a promo that belongs with this set)."
            >
              Card not listed?
            </button>
            {viewMode === 'binder' && (
              <>
                <select className="select" value={order} onChange={(e) => setBinderOrder(e.target.value as BinderOrder)} aria-label="Binder order">
                  <option value="card">Order: card by card</option>
                  <option value="section">Order: by section</option>
                </select>
                <div className="seg" role="group" aria-label="Pocket layout">
                  {LAYOUTS.map((l) => (
                    <button key={l} className={layout === l ? 'on' : ''} onClick={() => setLayout(l as Layout)} title={`${l.replace('x', '×')} pockets per page`}>
                      {l.replace('x', '×')}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="row small muted binder-chrome-note" style={{ margin: '0 2px 10px' }}>
            <span>
              {currentCopyName} · {viewMode === 'list' ? 'list' : 'binder'} · showing {filtered.length} of {all.length} slots ·{' '}
              {view === ALL
                ? 'Tap a copy chip to mark that binder, or tap the card for all copies / bulk & extras'
                : view === BULK
                  ? 'Spare cards for this set (binder extras + scanned bulk). Tap a card to adjust quantity'
                  : 'Tap a card to mark it owned / missing'}{' '}
              · ⓘ for details
              {viewMode === 'list' ? ' · sorted by number' : ''}
            </span>
            <label
              className="row small"
              style={{ gap: 5, marginLeft: 'auto' }}
              title="Draw a soft red ring around missing pockets and copy chips"
            >
              <input
                type="checkbox"
                checked={highlightMissing}
                onChange={(e) => setHighlightMissing(e.target.checked)}
              />
              Highlight missing
            </label>
            <label className="row small" style={{ gap: 5 }} title="Show an “Are you sure?” before cards are added or removed">
              <input type="checkbox" checked={askFirst} onChange={(e) => setConfirmChanges(e.target.checked)} />
              Ask before adding/removing
            </label>
            <label
              className="row small"
              style={{ gap: 5 }}
              title="Confetti / fireworks when you mark a card owned (scaled by market value)"
            >
              <input
                type="checkbox"
                checked={celebrationsOn}
                onChange={(e) => setCelebrationsEnabled(e.target.checked)}
              />
              Celebrations
            </label>
            <label
              className="row small"
              style={{ gap: 5 }}
              title="Send a downscaled scan photo to xAI for identification (requires sign-in)"
            >
              <input
                type="checkbox"
                checked={aiIdentifyOn}
                onChange={(e) => setAiIdentifyEnabled(e.target.checked)}
              />
              Use AI to identify cards
            </label>
            {extraSuggestions.length > 0 && (
              <button className="btn small accent" onClick={() => setShowExtras(true)}>
                💡 {extraSuggestions.length} extra{extraSuggestions.length === 1 ? '' : 's'} can fill gaps
              </button>
            )}
          </div>

          {view === BULK && viewMode === 'list' ? (
            <SetBulkPanel setId={setId} setName={summary.name} slots={all} />
          ) : filtered.length ? (
            <div className={highlightMissing ? 'binder-hl-missing' : undefined}>
              {viewMode === 'list' ? (
                <CollectionList
                  slots={filtered}
                  renderRow={(s) => (
                    <CollectionListRow
                      key={s.key}
                      slot={s}
                      official={data.official}
                      extras={sc.extras[s.key] ?? 0}
                      bulkQty={bulkByKey.get(s.key) ?? 0}
                      highlight={highlightSlotKey === s.key}
                      mode={
                        view === ALL
                          ? {
                              kind: 'all',
                              have: ownedCountFor(sc, s.key),
                              total: sc.copies.length,
                              copies: sc.copies.map((c) => ({ id: c.id, name: c.name, owned: !!sc.owned[c.id]?.[s.key] })),
                            }
                          : { kind: 'single', owned: !!sc.owned[view]?.[s.key], condition: sc.owned[view]?.[s.key]?.c }
                      }
                      onClick={onClick}
                      onInfo={onInfo}
                      onToggleCopy={view === ALL ? onToggleCopy : undefined}
                    />
                  )}
                />
              ) : (
                <BinderSpread
                  slots={filtered}
                  layout={layout}
                  breakBefore={breaks}
                  resetKey={`${rarity}|${variant}|${show}|${sort}|${view}|${order}`}
                  focusSlotKey={focusSlotKey}
                  onFocusApplied={() => setFocusSlotKey(null)}
                  highlightSlotKey={highlightSlotKey}
                  shellStyle={shell?.style as CSSProperties | undefined}
                  shellClassName={shell ? `tinted binder-tone-${shell.tone}` : undefined}
                  cover={
                    <div className="cover-inner">
                      {summary.logo && <SetLogo src={summary.logo} name={summary.name} />}
                      <div className="cover-title">{summary.name}</div>
                      <div className="cover-sub">{currentCopyName}</div>
                      <div className="cover-sub">
                        {view === BULK
                          ? 'Bulk & extras — cards outside your binder copies'
                          : order === 'section'
                            ? 'Main set → reverse holos → patterns → promos'
                            : 'Card by card, promos at the back'}
                      </div>
                    </div>
                  }
                  pageAction={
                    view === BULK
                      ? undefined
                      : (pageSlots) => {
                          const copyIds = view === ALL ? sc.copies.map((c) => c.id) : [view];
                          const allOwned = pageSlots.every((s) => copyIds.every((cid) => sc.owned[cid]?.[s.key]));
                          return (
                            <button
                              className={`page-toggle ${allOwned ? 'on' : ''}`}
                              aria-pressed={allOwned}
                              title={
                                allOwned
                                  ? `Clear every card on this page${view === ALL ? ' in all copies' : ''}`
                                  : `Mark every card on this page as owned${view === ALL ? ' in all copies' : ''}`
                              }
                              onClick={async () => {
                                const where = view === ALL ? 'every copy' : sc.copies.find((c) => c.id === view)?.name ?? 'this copy';
                                const ok = await confirmChange(
                                  allOwned
                                    ? { title: 'Clear this page?', message: `Remove all ${pageSlots.length} cards on this page from ${where}?`, confirmLabel: 'Clear page', danger: true }
                                    : { title: 'Mark this page?', message: `Add all ${pageSlots.length} cards on this page to ${where}? New cards are marked Near Mint.`, confirmLabel: 'Mark page' },
                                );
                                if (ok) {
                                  const metaByKey = Object.fromEntries(pageSlots.map((s) => [s.key, slotMeta(s)]));
                                  setOwnedMany(setId, copyIds, pageSlots.map((s) => s.key), !allOwned, metaByKey);
                                }
                              }}
                            >
                              {allOwned ? '✓ Page complete' : 'Mark page'}
                            </button>
                          );
                        }
                  }
                  renderPocket={(s) => (
                    <Pocket
                      slot={s}
                      extras={sc.extras[s.key] ?? 0}
                      bulkQty={bulkByKey.get(s.key) ?? 0}
                      mode={
                        view === ALL || view === BULK
                          ? {
                              kind: 'all',
                              have: ownedCountFor(sc, s.key),
                              total: sc.copies.length,
                              copies: sc.copies.map((c) => ({ id: c.id, name: c.name, owned: !!sc.owned[c.id]?.[s.key] })),
                            }
                          : { kind: 'single', owned: !!sc.owned[view]?.[s.key], condition: sc.owned[view]?.[s.key]?.c }
                      }
                      onClick={onClick}
                      onInfo={onInfo}
                      onToggleCopy={view === ALL ? onToggleCopy : undefined}
                    />
                  )}
                />
              )}
            </div>
          ) : (
            <div
              className={['binder-wrap', shell ? `tinted binder-tone-${shell.tone}` : ''].filter(Boolean).join(' ')}
              style={shell?.style as CSSProperties | undefined}
            >
              <div className="empty-state">
                {view === BULK
                  ? 'No bulk or extras for this set yet. Scan a spare card, or add extras from a card’s details.'
                  : show === 'missing'
                    ? '🎉 Nothing missing here — this view is complete!'
                    : show === 'have'
                      ? 'No cards marked yet in this view.'
                      : 'No cards match these filters.'}
              </div>
            </div>
          )}
          </>
          )}
        </>
      )}

      {arranging && data && <BackOfBinderModal setId={setId} data={data} sc={sc} order={order} onClose={() => setArranging(false)} />}
      {adding && <AddCardsModal setId={setId} setName={summary.name} seriesId={summary.seriesId} sc={sc} ownNames={new Set(data?.slots.map((s) => s.name) ?? [])} onClose={() => setAdding(false)} />}
      {manage && <ManageCopies setId={setId} sc={sc} onClose={() => setManage(false)} />}
      {panelSlot && (
        <Modal title={`#${panelSlot.localId} ${panelSlot.name}`} onClose={() => setPanelSlot(null)}>
          <div className="muted small" style={{ marginTop: -6, marginBottom: 10 }}>{panelSlot.variantLabel} — which copies have this card?</div>
          <CopiesEditor setId={setId} setName={summary.name} sc={sc} slot={panelSlot} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn small" onClick={() => { setDetailSlot(panelSlot); setPanelSlot(null); }}>Card details & prices</button>
            <div className="spacer" />
            <button className="btn primary" onClick={() => setPanelSlot(null)}>Done</button>
          </div>
        </Modal>
      )}
      {detailSlot && data && (
        <CardDetail
          setId={setId}
          data={data}
          sc={sc}
          slot={detailSlot}
          navSlots={filtered}
          onNavigate={setDetailSlot}
          onClose={() => setDetailSlot(null)}
        />
      )}
      {showExtras && (
        <Modal title="Extras that can fill gaps" onClose={() => setShowExtras(false)}>
          {extraSuggestions.length === 0 && <p className="muted">All your extras are used up. 🎉</p>}
          {extraSuggestions.map(({ slot, missing }) => (
            <div key={slot.key} className="check-row" style={{ flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 160px' }}>
                <b>#{slot.localId} {slot.name}</b>
                <div className="muted small">{slot.variantLabel} · {sc.extras[slot.key]} extra</div>
              </div>
              {missing.slice(0, sc.extras[slot.key]).map((c) => (
                <button
                  key={c.id}
                  className="btn small accent"
                  onClick={async () => {
                    if (await confirmChange({ title: 'Move an extra?', message: `Move one spare #${slot.localId} ${slot.name} into ${c.name}?`, confirmLabel: 'Move it' }))
                      applyExtraToCopy(setId, slot.key, c.id, slotMeta(slot));
                  }}
                >
                  Put in {c.name}
                </button>
              ))}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}
