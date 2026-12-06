import { useMemo, useState } from 'react';
import { useCatalog } from '../lib/useCatalog';
import { href } from '../lib/router';
import { money } from '../lib/format';
import { SearchIcon } from './Icons';
import {
  ACTIVITY_FILTER_KINDS,
  activityKindLabel,
  pendingPlacements,
  type ActivityEntry,
  type ActivityKind,
} from '../store/activity';
import {
  isReadOnly,
  markActivityPlaced,
  undoMarkPlaced,
  undoPurchase,
  useCollection,
} from '../store/collection';
import { showToast } from '../lib/toast';

type Sort = 'newest' | 'oldest' | 'name' | 'set' | 'price';

function entryTitle(e: ActivityEntry): string {
  if (e.sealedName) return e.sealedName;
  if (e.cardName) return `#${e.localId ?? '?'} ${e.cardName}`;
  return e.slotKey ?? e.kind;
}

function formatWhen(at: number) {
  return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function Activity() {
  const collection = useCollection();
  const { catalog } = useCatalog();
  const log = collection.activity ?? [];
  const pending = pendingPlacements(log);
  const readOnly = isReadOnly();

  const [filterSet, setFilterSet] = useState('');
  const [filterCopy, setFilterCopy] = useState('');
  const [filterKind, setFilterKind] = useState<ActivityKind | 'pending' | ''>('');
  const [filterRarity, setFilterRarity] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('newest');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const setName = (id: string) => catalog?.sets.find((s) => s.id === id)?.name ?? id;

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
    return [...r].sort();
  }, [log]);

  const history = useMemo(() => {
    const pendingLatestIds = new Set(pending.map((p) => p.id));
    const needle = q.trim().toLowerCase().replace(/^#/, '');
    const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : 0;
    const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : Infinity;

    let out = log.filter((e) => {
      if (filterSet && e.setId !== filterSet) return false;
      if (filterCopy && e.copyName !== filterCopy) return false;
      if (filterRarity && e.rarity !== filterRarity) return false;
      if (filterKind === 'pending') return pendingLatestIds.has(e.id);
      if (filterKind && e.kind !== filterKind) return false;
      if (e.at < fromMs || e.at > toMs) return false;
      if (needle) {
        const hay = `${e.cardName ?? ''} ${e.localId ?? ''} ${e.setName} ${e.sealedName ?? ''} ${e.variantLabel ?? ''} ${e.copyName ?? ''} ${activityKindLabel(e.kind)}`.toLowerCase();
        const num = (e.localId ?? '').toLowerCase().replace(/^0+(?=\d)/, '');
        if (!hay.includes(needle) && num !== needle.replace(/^0+(?=\d)/, '')) return false;
      }
      return true;
    });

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
  }, [log, pending, filterSet, filterCopy, filterKind, filterRarity, q, sort, fromDate, toDate]);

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
          Purchases, binder adds and removals, and sealed product changes will show up here — including reminders of cards still to place in
          your physical binder.
        </p>
        <a className="btn primary" href={href.shopping()}>
          Go to shopping list
        </a>
      </div>
    );
  }

  return (
    <div className="activity">
      <div className="lib-head">
        <h1>Activity</h1>
        <span className="muted small">
          {pending.length ? `${pending.length} to place in binder · ` : ''}
          {log.length.toLocaleString()} logged event{log.length === 1 ? '' : 's'}
        </span>
      </div>

      {pending.length > 0 && filterKind !== 'pending' && (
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
                  <time className="muted small" dateTime={new Date(e.at).toISOString()}>
                    {formatWhen(e.at)}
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

      <div className="toolbar card no-print">
        <label className="row small" style={{ gap: 6 }}>
          Set
          <select className="select" value={filterSet} onChange={(e) => setFilterSet(e.target.value)} aria-label="Filter by set">
            <option value="">All sets</option>
            {setIds.map((id) => (
              <option key={id} value={id}>
                {setName(id)}
              </option>
            ))}
          </select>
        </label>
        <label className="row small" style={{ gap: 6 }}>
          Copy
          <select className="select" value={filterCopy} onChange={(e) => setFilterCopy(e.target.value)} aria-label="Filter by copy">
            <option value="">All copies</option>
            {copyNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="row small" style={{ gap: 6 }}>
          Type
          <select
            className="select"
            value={filterKind}
            onChange={(e) => setFilterKind(e.target.value as ActivityKind | 'pending' | '')}
            aria-label="Filter by activity type"
          >
            <option value="">All activity</option>
            {ACTIVITY_FILTER_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="row small" style={{ gap: 6 }}>
          Rarity
          <select className="select" value={filterRarity} onChange={(e) => setFilterRarity(e.target.value)} aria-label="Filter by rarity">
            <option value="">All rarities</option>
            {rarities.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <div className="search" style={{ maxWidth: 220 }}>
          <SearchIcon />
          <input className="input" placeholder="Name or number…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search activity" />
        </div>
        <label className="row small" style={{ gap: 6 }}>
          Sort
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort activity">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Card / product name</option>
            <option value="set">Set</option>
            <option value="price">Price (high → low)</option>
          </select>
        </label>
        <label className="row small" style={{ gap: 6 }}>
          From
          <input className="input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label="From date" />
        </label>
        <label className="row small" style={{ gap: 6 }}>
          To
          <input className="input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} aria-label="To date" />
        </label>
      </div>

      <div className="card" style={{ padding: '4px 0' }}>
        <ul className="activity-list history">
          {history.map((e) => (
            <li key={e.id} className="activity-item">
              <div className="activity-item-body">
                <div>
                  <span className="pill">{activityKindLabel(e.kind)}</span>{' '}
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
                <time className="muted small" dateTime={new Date(e.at).toISOString()}>
                  {formatWhen(e.at)}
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
