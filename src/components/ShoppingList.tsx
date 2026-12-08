import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
import { PENDING_ART, publicUrl } from '../data/images';
import { binderLocation, unknownLocation } from '../store/binderLocation';
import { isShoppingDismissed } from '../store/purchase';
import type { Slot } from '../data/types';
import { ExternalIcon, SearchIcon } from './Icons';
import { celebrateOwned, originFromEvent } from '../lib/celebration';
import { confirmChange } from '../lib/confirm';
import { showToast } from '../lib/toast';
import { loadSessionJson, saveSessionJson } from '../lib/sessionState';
import {
  SHOPPING_SORT_OPTIONS,
  VARIANT_KINDS,
  cycleShoppingSort,
  filterCopiesNeeding,
  filterShoppingLines,
  isAllSelected,
  matchesMulti,
  normalizeShoppingSort,
  removeShoppingChip,
  resetShoppingFilters,
  shoppingActiveChips,
  shoppingFiltersForSession,
  shoppingFiltersFromSession,
  shoppingSortAria,
  shoppingSortIndicator,
  shoppingTotals,
  slotGroupId,
  slotGroupLabel,
  sortRarities,
  sortShoppingLines,
  syncMultiSelection,
  variantKind,
  type ShoppingFilterState,
  type ShoppingSortColumn,
} from '../lib/listFilters';
import { ActiveFilterSummary, CollapsibleFilters, MultiSelectDimension } from './MultiFilter';

interface Line {
  setId: string;
  setName: string;
  slot: Slot;
  qty: number;
  copies: string[];
  links: ReturnType<typeof findLinks>;
  isPromoSet?: boolean;
}

const SESSION_KEY = 'cv.shopping.filters';

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function SortableTh({
  column,
  sort,
  onSort,
  children,
  className,
  title,
}: {
  column: ShoppingSortColumn | 'running';
  sort: string;
  onSort: (column: ShoppingSortColumn) => void;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  const target: ShoppingSortColumn = column === 'running' ? 'line' : column;
  const aria = shoppingSortAria(sort, column);
  const indicator = shoppingSortIndicator(sort, column);
  const hint =
    column === 'running'
      ? 'Sort by line total (running total is recomputed after sorting)'
      : title;
  return (
    <th className={className} aria-sort={aria} title={hint}>
      <button
        type="button"
        className="th-sort"
        onClick={() => onSort(target)}
        aria-label={
          indicator
            ? `Sort by ${typeof children === 'string' ? children : target}; currently ${aria}`
            : `Sort by ${typeof children === 'string' ? children : target}`
        }
      >
        <span>{children}</span>
        <span className={`th-sort-ind${indicator ? ' on' : ''}`} aria-hidden="true">
          {indicator || '↕'}
        </span>
      </button>
    </th>
  );
}

export function ShoppingList() {
  const { catalog } = useCatalog();
  const collection = useCollection();
  const started = startedSetIds(collection);
  const cached = useCachedSets(started);
  // Multi-selects are not session-persisted (stale partials / __cleared__ were narrowing the list on load).
  // q / maxPrice / sort still survive remounts within the tab.
  const [filters, setFilters] = useState<ShoppingFilterState>(() =>
    shoppingFiltersFromSession(loadSessionJson(SESSION_KEY, {})),
  );
  useEffect(() => {
    saveSessionJson(SESSION_KEY, shoppingFiltersForSession(filters));
  }, [filters.maxPrice, filters.q, filters.sort]); // eslint-disable-line react-hooks/exhaustive-deps

  const setName = (id: string) => catalog?.sets.find((s) => s.id === id)?.name ?? cached[id]?.name ?? id;

  const patch = (partial: Partial<ShoppingFilterState>) => setFilters((f) => ({ ...f, ...partial }));

  /** Every copy name across started sets (universe — not narrowed by the Set filter). */
  const copyNames = useMemo(() => {
    const names: string[] = [];
    for (const id of started) {
      for (const c of setCollectionOf(collection, id).copies) if (!names.includes(c.name)) names.push(c.name);
    }
    return names;
  }, [started.join(','), collection]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Full shopping universe (no set/copy/characteristic filters) — drives option lists + Reset. */
  const universe = useMemo(() => {
    const out: Line[] = [];
    for (const id of started) {
      const d = cached[id];
      if (!d) continue;
      const sc = setCollectionOf(collection, id);
      for (const slot of binderSlots(d, sc)) {
        if (isShoppingDismissed(sc, slot.key)) continue;
        const need = copiesNeeding(sc, slot);
        if (!need.length) continue;
        out.push({
          setId: id,
          setName: d.name,
          slot,
          qty: need.length,
          copies: need.map((c) => c.name),
          links: findLinks(slot, d.name, d.official),
          isPromoSet: !!d.isPromoSet,
        });
      }
    }
    return out;
  }, [started.join(','), cached, collection]); // eslint-disable-line react-hooks/exhaustive-deps

  const rarities = useMemo(
    () => sortRarities([...new Set(universe.map((l) => l.slot.rarity).filter(Boolean))]),
    [universe],
  );
  const kindOptions = useMemo(() => {
    const present = new Set(universe.map((l) => variantKind(l.slot)));
    return VARIANT_KINDS.filter(([k]) => present.has(k)).map(([k, label]) => ({ value: k, label }));
  }, [universe]);

  const groupOptions = useMemo(() => {
    const ids = new Set(universe.map((l) => slotGroupId(l.slot, !!l.isPromoSet)));
    return [...ids]
      .map((id) => ({ value: id, label: slotGroupLabel(id) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [universe]);

  const kindValues = useMemo(() => kindOptions.map((o) => o.value), [kindOptions]);
  const groupValues = useMemo(() => groupOptions.map((o) => o.value), [groupOptions]);
  /** Unfiltered option catalog — Reset / sync / chips / checkboxes all use this. */
  const universeOptions = useMemo(
    () => ({ sets: started, copies: copyNames, rarities, kinds: kindValues, groups: groupValues }),
    [started.join(','), copyNames.join('\0'), rarities.join('\0'), kindValues.join('\0'), groupValues.join('\0')], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Candidate lines after set + copy multi-select (characteristic filters applied below).
  const all = useMemo(() => {
    const out: Line[] = [];
    for (const l of universe) {
      if (!matchesMulti(filters.sets, l.setId, started)) continue;
      const need = filterCopiesNeeding(
        l.copies.map((name) => ({ name })),
        filters.copies,
        copyNames,
      );
      if (!need.length) continue;
      out.push({ ...l, qty: need.length, copies: need.map((c) => c.name) });
    }
    return out;
  }, [universe, started.join(','), filters.sets.join('\0'), filters.copies.join('\0'), copyNames.join('\0')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Default every dimension to All on first load; newly appeared options join as selected.
  const prevFilterOptions = useRef({
    sets: [] as string[],
    copies: [] as string[],
    rarities: [] as string[],
    kinds: [] as string[],
    groups: [] as string[],
  });
  useEffect(() => {
    const prev = prevFilterOptions.current;
    setFilters((f) => {
      const sets = started.length ? syncMultiSelection(f.sets, started, prev.sets) : f.sets;
      const copies = copyNames.length ? syncMultiSelection(f.copies, copyNames, prev.copies) : f.copies;
      const nextRarities = rarities.length ? syncMultiSelection(f.rarities, rarities, prev.rarities) : f.rarities;
      const kinds = kindValues.length ? syncMultiSelection(f.kinds, kindValues, prev.kinds) : f.kinds;
      const groups = groupValues.length ? syncMultiSelection(f.groups, groupValues, prev.groups) : f.groups;
      if (
        sameList(sets, f.sets) &&
        sameList(copies, f.copies) &&
        sameList(nextRarities, f.rarities) &&
        sameList(kinds, f.kinds) &&
        sameList(groups, f.groups)
      ) {
        return f;
      }
      return { ...f, sets, copies, rarities: nextRarities, kinds, groups };
    });
    if (started.length) prev.sets = [...started];
    if (copyNames.length) prev.copies = [...copyNames];
    if (rarities.length) prev.rarities = [...rarities];
    if (kindValues.length) prev.kinds = [...kindValues];
    if (groupValues.length) prev.groups = [...groupValues];
  }, [started.join(','), copyNames.join('\0'), rarities.join('\0'), kindValues.join('\0'), groupValues.join('\0')]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines = useMemo(() => {
    const out = filterShoppingLines(all, filters, {
      rarities: universeOptions.rarities,
      kinds: universeOptions.kinds,
      groups: universeOptions.groups,
    });
    return sortShoppingLines(out, filters.sort);
  }, [all, filters, universeOptions]);

  const sortValue = (() => {
    const n = normalizeShoppingSort(filters.sort);
    if (SHOPPING_SORT_OPTIONS.some((o) => o.value === n)) return n;
    // Legacy rarity/name still sort; show them until the user picks a column sort.
    if (filters.sort === 'rarity' || filters.sort === 'name') return filters.sort;
    return n;
  })();

  const sortOptions =
    sortValue === 'rarity' || sortValue === 'name'
      ? [
          ...SHOPPING_SORT_OPTIONS,
          ...(sortValue === 'rarity' ? [{ value: 'rarity', label: 'Rarest first' }] : []),
          ...(sortValue === 'name' ? [{ value: 'name', label: 'Card name (A–Z)' }] : []),
        ]
      : SHOPPING_SORT_OPTIONS;

  const onHeaderSort = (column: ShoppingSortColumn) => {
    patch({ sort: cycleShoppingSort(filters.sort, column) });
  };

  const { totalQty, total, unpriced } = shoppingTotals(lines);
  const notLoaded = started.filter((id) => !cached[id]);
  const chips = shoppingActiveChips(filters, { setName }, universeOptions);
  const preferCopies =
    filters.copies.length && !isAllSelected(filters.copies, copyNames) ? filters.copies : undefined;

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
   * free copy as owned (preferring the copy filter when set), so the line drops naturally.
   */
  const onPurchased = async (l: Line, e?: { clientX?: number; clientY?: number; currentTarget?: EventTarget | null }) => {
    if (isReadOnly()) return;
    const origin = originFromEvent(e);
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
      preferCopyNames: preferCopies,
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
    celebrateOwned({ price: l.slot.price, origin });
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

  const printSets = filters.sets.length ? filters.sets.map(setName).join(', ') : 'all started sets';
  const printCopies = filters.copies.length ? ` — ${filters.copies.join(', ')}` : '';

  return (
    <div className="shopping">
      <div className="lib-head">
        <h1>Shopping list</h1>
        <span className="muted small">Every missing card in the sets you've started</span>
        <div className="spacer" />
        <button className="btn" onClick={exportCsv} disabled={!lines.length}>Export CSV</button>
        <button className="btn" onClick={() => window.print()} disabled={!lines.length}>Print</button>
      </div>

      <ActiveFilterSummary
        chips={chips}
        onRemove={(chip) => setFilters((f) => removeShoppingChip(f, chip))}
        onReset={() => {
          // Always select the full universe — never the facet-narrowed lists from a filtered view.
          const next = resetShoppingFilters(universeOptions, filters.sort);
          prevFilterOptions.current = {
            sets: [...universeOptions.sets],
            copies: [...universeOptions.copies],
            rarities: [...universeOptions.rarities],
            kinds: [...universeOptions.kinds],
            groups: [...universeOptions.groups],
          };
          setFilters(next);
        }}
        countLabel={`${totalQty.toLocaleString()} card${totalQty === 1 ? '' : 's'} shown`}
        totalLabel={money(total)}
      />

      <CollapsibleFilters activeCount={chips.length} always={
        <div className="filter-always">
          <div className="search" style={{ flex: '1 1 160px', maxWidth: 280 }}>
            <SearchIcon />
            <input
              className="input"
              placeholder="Name or number…"
              value={filters.q}
              onChange={(e) => patch({ q: e.target.value })}
              aria-label="Search the shopping list"
            />
          </div>
          <label className="row small shop-sort-select" style={{ gap: 6 }}>
            Sort
            <select
              className="select"
              value={sortValue}
              onChange={(e) => patch({ sort: e.target.value })}
              aria-label="Sort shopping list"
            >
              {sortOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          <div className="total-box filter-total-box">
            <span className="muted small">{totalQty.toLocaleString()} cards · filtered total</span>
            <b>{money(total)}</b>
          </div>
        </div>
      }>
        <div className="filter-grid">
          <MultiSelectDimension
            label="Set"
            options={started.map((id) => ({ value: id, label: setName(id) }))}
            selected={filters.sets}
            onChange={(sets) => patch({ sets })}
          />
          <MultiSelectDimension
            label="Copy"
            options={copyNames.map((n) => ({ value: n, label: n }))}
            selected={filters.copies}
            onChange={(copies) => patch({ copies })}
            hint="All copies, or any subset — totals only count the chosen copies."
          />
          <MultiSelectDimension
            label="Rarity"
            options={rarities.map((r) => ({ value: r, label: r }))}
            selected={filters.rarities}
            onChange={(rarities) => patch({ rarities })}
          />
          <MultiSelectDimension
            label="Variant"
            options={kindOptions}
            selected={filters.kinds}
            onChange={(kinds) => patch({ kinds })}
            hint="Normal, holo, reverse holo, special patterns, 1st Edition, promos…"
          />
          <MultiSelectDimension
            label="Type / group"
            options={groupOptions}
            selected={filters.groups}
            onChange={(groups) => patch({ groups })}
            hint="Main set, Classic Collection, promos, energies…"
          />
          <label className="row small filter-max-price" style={{ gap: 6 }}>
            Max price $
            <input
              className="input"
              style={{ width: 88 }}
              inputMode="decimal"
              value={filters.maxPrice}
              onChange={(e) => patch({ maxPrice: e.target.value.replace(/[^0-9.]/g, '') })}
              placeholder="any"
              aria-label="Maximum price"
            />
          </label>
        </div>
      </CollapsibleFilters>

      <div className="print-only">
        <b>Card Vault shopping list</b> — {printSets}{printCopies} — {new Date().toLocaleDateString()} — {totalQty} cards, {money(total)}
      </div>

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
              <SortableTh column="card" sort={filters.sort} onSort={onHeaderSort}>Card</SortableTh>
              <SortableTh column="set" sort={filters.sort} onSort={onHeaderSort}>Set</SortableTh>
              <SortableTh column="variant" sort={filters.sort} onSort={onHeaderSort}>Variant</SortableTh>
              <SortableTh column="qty" sort={filters.sort} onSort={onHeaderSort} className="num">Qty needed</SortableTh>
              <SortableTh column="price" sort={filters.sort} onSort={onHeaderSort} className="num" title="Items with no market price always sort last">Price</SortableTh>
              <SortableTh column="line" sort={filters.sort} onSort={onHeaderSort} className="num">Line total</SortableTh>
              <SortableTh column="running" sort={filters.sort} onSort={onHeaderSort} className="num">Running total</SortableTh>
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
                        <img
                          className="thumb no-print"
                          src={publicUrl(l.slot.image || PENDING_ART)}
                          alt=""
                          loading="lazy"
                          onError={(e) => {
                            const pending = publicUrl(PENDING_ART);
                            if (!e.currentTarget.src.endsWith('pending.webp')) e.currentTarget.src = pending;
                            else e.currentTarget.style.visibility = 'hidden';
                          }}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <b>#{l.slot.localId} {l.slot.name}</b>
                          <div className="muted small">{l.slot.rarity} · {l.slot.variantLabel}</div>
                          <div className="shop-buy-mobile no-print">
                            <button type="button" className="btn touch accent" disabled={isReadOnly()} onClick={(e) => onPurchased(l, e)}>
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
                      <button type="button" className="btn touch accent" disabled={isReadOnly()} onClick={(e) => onPurchased(l, e)}>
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
        {!lines.length && <div className="empty-state" style={{ color: 'var(--ink-3)' }}>🎉 Nothing to buy {chips.length ? 'with these filters' : ''} — complete!</div>}
      </div>
    </div>
  );
}
