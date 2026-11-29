import { useCallback, useMemo, useState } from 'react';
import { useCatalog } from '../lib/useCatalog';
import { useSetData } from '../lib/useSetData';
import { href } from '../lib/router';
import { dateLabel, year } from '../lib/format';
import { isOwned, setCollectionOf, setLayout, toggleOwned, useCollection } from '../store/collection';
import { LAYOUTS, type Layout } from '../store/types';
import type { Slot } from '../data/types';
import { BackIcon, SearchIcon } from './Icons';
import { SetLogo } from './SetLogo';
import { BinderSpread } from './BinderSpread';
import { Pocket } from './Pocket';

export function Binder({ setId }: { setId: string }) {
  const { catalog } = useCatalog();
  const summary = catalog?.sets.find((s) => s.id === setId);
  const { data, loading, progress, error } = useSetData(summary);
  const collection = useCollection();
  const sc = setCollectionOf(collection, setId);
  const layout = collection.settings.layout;
  const copyId = sc.copies[0].id;

  const [q, setQ] = useState('');
  const [rarity, setRarity] = useState('');
  const [variant, setVariant] = useState('');

  const rarities = useMemo(() => [...new Set(data?.slots.map((s) => s.rarity) ?? [])].sort(), [data]);
  const variants = useMemo(() => [...new Set(data?.slots.map((s) => s.variantLabel) ?? [])].sort(), [data]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase().replace(/^#/, '');
    return data.slots.filter((s) => {
      if (rarity && s.rarity !== rarity) return false;
      if (variant && s.variantLabel !== variant) return false;
      if (needle) {
        const num = s.localId.toLowerCase();
        const numNoZeros = num.replace(/^0+(?=\d)/, '');
        if (!s.name.toLowerCase().includes(needle) && num !== needle && numNoZeros !== needle.replace(/^0+(?=\d)/, '')) return false;
      }
      return true;
    });
  }, [data, q, rarity, variant]);

  const onClick = useCallback((slot: Slot) => toggleOwned(setId, copyId, slot.key), [setId, copyId]);
  const onInfo = useCallback((_slot: Slot) => {}, []);

  if (!catalog) return <div className="loading"><div className="spinner" />Loading…</div>;
  if (!summary) return <div className="error-box">That set wasn't found. <a href={href.library()}>Back to the library</a></div>;

  return (
    <div>
      <div className="binder-head">
        <a className="btn ghost" href={href.library()}><BackIcon /> Library</a>
        <SetLogo src={summary.logo} name={summary.name} />
        <div className="binder-title">
          <h1>{summary.name}</h1>
          <span className="muted small">
            {summary.seriesName}
            {data?.releaseDate || summary.releaseDate ? ` · ${year(data?.releaseDate ?? summary.releaseDate)}` : ''}
            {data ? ` · ${data.total} cards · ${data.slots.length} slots incl. all variants` : ''}
          </span>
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
      {error && <div className="error-box">{error}</div>}

      {data && (
        <>
          <div className="toolbar card">
            <div className="search">
              <SearchIcon />
              <input className="input" placeholder="Search name or number…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search cards" />
            </div>
            <select className="select" value={rarity} onChange={(e) => setRarity(e.target.value)} aria-label="Filter by rarity">
              <option value="">All rarities</option>
              {rarities.map((r) => <option key={r}>{r}</option>)}
            </select>
            <select className="select" value={variant} onChange={(e) => setVariant(e.target.value)} aria-label="Filter by variant">
              <option value="">All variants</option>
              {variants.map((v) => <option key={v}>{v}</option>)}
            </select>
            <div className="spacer" />
            <span className="muted small">Pockets</span>
            <div className="seg" role="group" aria-label="Pocket layout">
              {LAYOUTS.map((l) => (
                <button key={l} className={layout === l ? 'on' : ''} onClick={() => setLayout(l as Layout)}>{l.replace('x', '×')}</button>
              ))}
            </div>
          </div>

          <div className="muted small" style={{ margin: '0 2px 10px' }}>
            Showing {filtered.length} of {data.slots.length} slots · Prices updated {dateLabel(data.pricesUpdatedAt)}
          </div>

          {filtered.length ? (
            <BinderSpread
              slots={filtered}
              layout={layout}
              resetKey={`${q}|${rarity}|${variant}`}
              renderPocket={(s) => (
                <Pocket slot={s} mode={{ kind: 'single', owned: isOwned(sc, copyId, s.key) }} onClick={onClick} onInfo={onInfo} />
              )}
            />
          ) : (
            <div className="binder-wrap"><div className="empty-state">No cards match these filters.</div></div>
          )}
        </>
      )}
    </div>
  );
}
