import { useMemo } from 'react';
import { needsCardName, needsSealedName, UNKNOWN_SET, withActivityNames } from '../lib/activityNames';
import { useCatalog } from '../lib/useCatalog';
import { href } from '../lib/router';
import { money } from '../lib/format';
import { useSealedMany } from '../lib/useSealed';
import { useBackgroundPriceUpdates, useCachedSets } from '../lib/useSetData';
import { SearchIcon } from './Icons';
import {
  ACTIVITY_FILTER_KINDS,
  ACTIVITY_KIND_GROUPS,
  activityGroupOf,
  activityKindLabel,
  activityWhen,
  pendingPlacements,
  type ActivityEntry,
} from '../store/activity';
import {
  isReadOnly,
  markActivityPlaced,
  undoMarkPlaced,
  undoPurchase,
  useCollection,
} from '../store/collection';
import { showToast } from '../lib/toast';
import { useSessionState } from '../lib/sessionState';
import {
  EMPTY_ACTIVITY_FILTERS,
  activityActiveChips,
  isAllSelected,
  matchesDateRange,
  matchesMulti,
  removeActivityChip,
  sortRarities,
  type ActivityFilterState,
} from '../lib/listFilters';
import { ActiveFilterSummary, CollapsibleFilters, MultiSelectDimension } from './MultiFilter';

type Sort = 'newest' | 'oldest' | 'name' | 'set' | 'price';

const SESSION_KEY = 'cv.activity.filters';

function entryTitle(e: ActivityEntry): string {
  if (e.sealedName) return e.sealedName;
  if (e.cardName && e.localId) return `#${e.localId} ${e.cardName}`;
  if (e.cardName) return e.cardName;
  if (e.kind.startsWith('expense_')) return e.note?.split(' · ')[0] || 'Expense';
  return activityKindLabel(e.kind);
}

export function Activity() {
  const collection = useCollection();
  const { catalog } = useCatalog();
  const rawLog = collection.activity ?? [];
  const idsWhere = (test: (e: ActivityEntry) => boolean) => [...new Set(rawLog.filter(test).map((e) => e.setId))].sort();
  const unnamedSets = idsWhere(needsCardName);
  const cachedSets = useCachedSets(unnamedSets);
  const sealedBySet = useSealedMany(idsWhere(needsSealedName));
  // Sets never opened on this device are downloaded in the background, as on the home screen.
  const loadingNames = useBackgroundPriceUpdates((catalog?.sets ?? []).filter((s) => unnamedSets.includes(s.id)));
  const setName = (id: string) => (id ? (catalog?.sets.find((s) => s.id === id)?.name ?? cachedSets[id]?.name ?? UNKNOWN_SET) : 'General');
  const log = useMemo(
    () =>
      withActivityNames(rawLog, {
        setName,
        slotsBySet: Object.fromEntries(unnamedSets.map((id) => [id, [...(cachedSets[id]?.slots ?? []), ...(collection.sets[id]?.added ?? [])]])),
        sealedBySet,
      }),
    [rawLog, catalog, cachedSets, sealedBySet, collection.sets], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const pending = pendingPlacements(log);
  const readOnly = isReadOnly();
  const [filtersRaw, setFilters] = useSessionState<ActivityFilterState>(SESSION_KEY, EMPTY_ACTIVITY_FILTERS);
  // Older sessions may lack newer filter fields (groups / origin).
  const filters: ActivityFilterState = { ...EMPTY_ACTIVITY_FILTERS, ...filtersRaw };

  const patch = (partial: Partial<ActivityFilterState>) => setFilters((f) => ({ ...EMPTY_ACTIVITY_FILTERS, ...f, ...partial }));

  const setIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of log) ids.add(e.setId);
    return [...ids].sort((a, b) => setName(a).localeCompare(setName(b)));
  }, [log, catalog]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyNames = useMemo(() => {
    const names = new Set<string>();
    for (const e of log) if (e.copyName) names.add(e.copyName);
    return [...names].sort();
  }, [log]);

  const rarities = useMemo(() => {
    const r = new Set<string>();
    for (const e of log) if (e.rarity) r.add(e.rarity);
    return sortRarities([...r]);
  }, [log]);

  const kindValues = useMemo(() => ACTIVITY_FILTER_KINDS.map((k) => k.value), []);
  const groupValues = useMemo(() => ACTIVITY_KIND_GROUPS.map((g) => g.value), []);

  const history = useMemo(() => {
    const pendingLatestIds = new Set(pending.map((p) => p.id));
    const needle = filters.q.trim().toLowerCase().replace(/^#/, '');
    const kindsUnrestricted = !filters.kinds.length || isAllSelected(filters.kinds, kindValues);
    const groupsUnrestricted = !filters.groups.length || isAllSelected(filters.groups, groupValues);

    let out = log.filter((e) => {
      if (!matchesMulti(filters.sets, e.setId, setIds)) return false;
      if (!matchesMulti(filters.copies, e.copyName, copyNames)) return false;
      if (!matchesMulti(filters.rarities, e.rarity, rarities)) return false;
      if (!groupsUnrestricted && !filters.groups.includes(activityGroupOf(e.kind))) return false;
      if (!kindsUnrestricted) {
        const pendingHit = filters.kinds.includes('pending') && pendingLatestIds.has(e.id);
        const kindHit = filters.kinds.includes(e.kind);
        if (!pendingHit && !kindHit) return false;
      }
      if (filters.origin === 'live' && e.backfilled) return false;
      if (filters.origin === 'backfilled' && !e.backfilled) return false;
      if (!matchesDateRange(e.at, filters.fromDate, filters.toDate, !!e.undated)) return false;
      if (needle) {
        const hay = `${e.cardName ?? ''} ${e.localId ?? ''} ${e.setName} ${e.sealedName ?? ''} ${e.variantLabel ?? ''} ${e.copyName ?? ''} ${activityKindLabel(e.kind)}`.toLowerCase();
        const num = (e.localId ?? '').toLowerCase().replace(/^0+(?=\d)/, '');
        if (!hay.includes(needle) && num !== needle.replace(/^0+(?=\d)/, '')) return false;
      }
      return true;
    });

    const sort = filters.sort as Sort;
    if (sort === 'newest') out = out.slice().sort((a, b) => b.at - a.at);
    else if (sort === 'oldest') out = out.slice().sort((a, b) => a.at - b.at);
    else if (sort === 'name') out = out.slice().sort((a, b) => entryTitle(a).localeCompare(entryTitle(b)) || b.at - a.at);
    else if (sort === 'set') out = out.slice().sort((a, b) => a.setName.localeCompare(b.setName) || b.at - a.at);
    else if (sort === 'price')
      out = out.slice().sort((a, b) => {
        if (a.price == null || b.price == null) return a.price == null ? (b.price == null ? 0 : 1) : -1;
        return (b.price ?? 0) - (a.price ?? 0);
      });
    return out;
  }, [log, pending, filters, setIds, copyNames, rarities, kindValues, groupValues]);

  const chips = activityActiveChips(
    filters,
    {
      setName,
      kindLabel: (k) => ACTIVITY_FILTER_KINDS.find((x) => x.value === k)?.label ?? activityKindLabel(k as never),
      groupLabel: (g) => ACTIVITY_KIND_GROUPS.find((x) => x.value === g)?.label ?? g,
    },
    { sets: setIds, copies: copyNames, kinds: kindValues, groups: groupValues, rarities },
  );

  const onPlace = (groupId: string) => {
    if (markActivityPlaced(groupId)) {
      showToast({
        message: 'Marked as placed in binder',
        actionLabel: 'Undo',
        onAction: () => undoMarkPlaced(groupId),
      });
    }
  };

  const onUndoPurchase = (groupId: string, label: string) => {
    if (undoPurchase(groupId)) showToast({ message: `Undid purchase of ${label}` });
  };

  if (!log.length) {
    return (
      <div>
        <h1>Activity</h1>
        <p className="muted">
          Purchases, binder adds and removals, bulk and extras, sealed products, expenses, conditions, and more will show up here — including reminders of
          cards still to place in your physical binder. Older collection history is reconstructed once as backfilled events.
        </p>
        <a className="btn primary" href={href.shopping()}>
          Go to shopping list
        </a>
      </div>
    );
  }

  const showPendingBanner =
    pending.length > 0 && !(filters.kinds.includes('pending') && !isAllSelected(filters.kinds, kindValues));

  return (
    <div className="activity">
      <div className="lib-head">
        <h1>Activity</h1>
        <span className="muted small">
          {pending.length ? `${pending.length} to place in binder · ` : ''}
          {log.length.toLocaleString()} logged event{log.length === 1 ? '' : 's'}
          {loadingNames ? ` · ${loadingNames}` : ''}
        </span>
      </div>

      {showPendingBanner && (
        <section className="activity-pending card">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>To place in binder</h2>
            <span className="pill accent">{pending.length}</span>
          </div>
          <ul className="activity-list">
            {pending.map((e) => (
              <li key={e.groupId} className="activity-item pending">
                <div className="activity-item-body">
                  <div>
                    <b>{entryTitle(e)}</b>
                    {e.variantLabel ? <span className="muted"> · {e.variantLabel}</span> : null}
                  </div>
                  <div className="muted small">
                    {e.setName} · {e.copyName ?? 'copy'}
                    {e.locationLabel ? ` · ${e.locationLabel}` : ''}
                  </div>
                  <time className="muted small" dateTime={activityWhen(e).iso}>
                    {activityWhen(e).label}
                  </time>
                </div>
                {!readOnly && (
                  <div className="activity-actions">
                    <button type="button" className="btn touch primary" onClick={() => onPlace(e.groupId)}>
                      Mark placed
                    </button>
                    <button type="button" className="btn touch ghost" onClick={() => onUndoPurchase(e.groupId, entryTitle(e))}>
                      Undo purchase
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ActiveFilterSummary
        chips={chips}
        onRemove={(chip) => setFilters((f) => removeActivityChip(f, chip))}
        onReset={() => setFilters({ ...EMPTY_ACTIVITY_FILTERS, sort: filters.sort })}
        countLabel={`${history.length.toLocaleString()} event${history.length === 1 ? '' : 's'} shown`}
      />

      <CollapsibleFilters
        activeCount={chips.length}
        always={
          <div className="filter-always">
            <div className="search" style={{ flex: '1 1 160px', maxWidth: 280 }}>
              <SearchIcon />
              <input
                className="input"
                placeholder="Name or number…"
                value={filters.q}
                onChange={(e) => patch({ q: e.target.value })}
                aria-label="Search activity"
              />
            </div>
            <label className="row small" style={{ gap: 6 }}>
              Sort
              <select className="select" value={filters.sort} onChange={(e) => patch({ sort: e.target.value })} aria-label="Sort activity">
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Card / product name</option>
                <option value="set">Set</option>
                <option value="price">Price (high → low)</option>
              </select>
            </label>
          </div>
        }
      >
        <div className="filter-grid">
          <MultiSelectDimension
            label="Set"
            options={setIds.map((id) => ({ value: id, label: setName(id) }))}
            selected={filters.sets}
            onChange={(sets) => patch({ sets })}
          />
          <MultiSelectDimension
            label="Copy"
            options={copyNames.map((n) => ({ value: n, label: n }))}
            selected={filters.copies}
            onChange={(copies) => patch({ copies })}
          />
          <MultiSelectDimension
            label="Group"
            options={ACTIVITY_KIND_GROUPS.map((g) => ({ value: g.value, label: g.label }))}
            selected={filters.groups}
            onChange={(groups) => patch({ groups })}
          />
          <MultiSelectDimension
            label="Type"
            options={ACTIVITY_FILTER_KINDS.map((k) => ({ value: k.value, label: k.label }))}
            selected={filters.kinds}
            onChange={(kinds) => patch({ kinds })}
          />
          <MultiSelectDimension
            label="Rarity"
            options={rarities.map((r) => ({ value: r, label: r }))}
            selected={filters.rarities}
            onChange={(rarities) => patch({ rarities })}
          />
          <label className="row small" style={{ gap: 6 }}>
            Origin
            <select
              className="select"
              value={filters.origin}
              onChange={(e) => patch({ origin: e.target.value })}
              aria-label="Filter live or backfilled activity"
            >
              <option value="">Live + backfilled</option>
              <option value="live">Live only</option>
              <option value="backfilled">Backfilled only</option>
            </select>
          </label>
          <div className="filter-dates">
            <label className="row small" style={{ gap: 6 }}>
              From
              <input className="input" type="date" value={filters.fromDate} onChange={(e) => patch({ fromDate: e.target.value })} aria-label="From date" />
            </label>
            <label className="row small" style={{ gap: 6 }}>
              To
              <input className="input" type="date" value={filters.toDate} onChange={(e) => patch({ toDate: e.target.value })} aria-label="To date" />
            </label>
          </div>
        </div>
      </CollapsibleFilters>

      <div className="card" style={{ padding: '4px 0' }}>
        <ul className="activity-list history">
          {history.map((e) => (
            <li key={e.id} className="activity-item">
              <div className="activity-item-body">
                <div>
                  <span className="pill">{activityKindLabel(e.kind)}</span>{' '}
                  {e.backfilled && <span className="pill">Backfilled</span>}{' '}
                  <b>{entryTitle(e)}</b>
                  {e.variantLabel && <span className="muted"> · {e.variantLabel}</span>}
                  {e.price != null && <span className="muted"> · {money(e.price)}</span>}
                </div>
                <div className="muted small">
                  {e.setName}
                  {e.copyName ? ` · ${e.copyName}` : ''}
                  {e.locationLabel ? ` · ${e.locationLabel}` : ''}
                  {e.note ? ` · ${e.note}` : ''}
                </div>
                <time className="muted small" dateTime={activityWhen(e).iso}>
                  {activityWhen(e).label}
                </time>
              </div>
              {!readOnly && (e.kind === 'purchase' || e.kind === 'unplaced') && pending.some((p) => p.groupId === e.groupId && p.id === e.id) && (
                <div className="activity-actions">
                  <button type="button" className="btn touch primary" onClick={() => onPlace(e.groupId)}>
                    Mark placed
                  </button>
                </div>
              )}
              {!readOnly && e.kind === 'placed' && (
                <div className="activity-actions">
                  <button
                    type="button"
                    className="btn touch ghost"
                    onClick={() => {
                      if (undoMarkPlaced(e.groupId))
                        showToast({ message: 'Back on the to-place list', actionLabel: 'Undo', onAction: () => markActivityPlaced(e.groupId) });
                    }}
                  >
                    Undo placed
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!history.length && <div className="empty-state" style={{ color: 'var(--ink-3)' }}>No activity matches these filters.</div>}
      </div>
    </div>
  );
}
