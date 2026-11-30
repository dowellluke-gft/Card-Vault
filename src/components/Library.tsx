import { useMemo, useState } from 'react';
import { refreshCatalog, useCatalog } from '../lib/useCatalog';
import { useCachedSets } from '../lib/useSetData';
import { href } from '../lib/router';
import { money, pct, year } from '../lib/format';
import { setCollectionOf, startedSetIds, useCollection } from '../store/collection';
import { ALL, computeStats, sealedStats } from '../store/stats';
import { useSealedMany } from '../lib/useSealed';
import type { SetSummary } from '../data/types';
import { SUBSETS, SUBSET_PARENT } from '../data/subsets';
import { SearchIcon } from './Icons';
import { SetLogo } from './SetLogo';
import { HomeSummary } from './HomeSummary';

export function Library() {
  const { catalog, loading, error } = useCatalog();
  const collection = useCollection();
  const [q, setQ] = useState('');
  const started = startedSetIds(collection);
  const startedKey = started.join(',');
  const startedIds = useMemo(() => new Set(startedKey.split(',')), [startedKey]);
  const cached = useCachedSets(started);
  const sealedMap = useSealedMany(started);

  const groups = useMemo(() => {
    if (!catalog) return [];
    const needle = q.trim().toLowerCase();
    const match = (s: SetSummary) =>
      !needle || s.name.toLowerCase().includes(needle) || s.seriesName.toLowerCase().includes(needle) || s.id.toLowerCase() === needle;
    // Newest era first; the catch-all "Miscellaneous" goes last.
    const series = [...catalog.series].sort((a, b) => (a.id === 'misc' ? 1 : b.id === 'misc' ? -1 : b.order - a.order));
    return series
      .map((se) => ({
        series: se,
        // Subsets (Classic Collection, Trainer Gallery…) live inside their main set's binder, so hide their own tile
        // unless you already started tracking it separately.
        sets: catalog.sets
          .filter((s) => s.seriesId === se.id && match(s) && (!SUBSET_PARENT[s.id] || startedIds.has(s.id)))
          .sort((a, b) => b.order - a.order),
      }))
      .filter((g) => g.sets.length);
  }, [catalog, q, startedIds]);

  const mySets = useMemo(() => {
    if (!catalog) return [];
    const needle = q.trim().toLowerCase();
    return started
      .map((id) => catalog.sets.find((s) => s.id === id))
      .filter((s): s is SetSummary => !!s && (!needle || s.name.toLowerCase().includes(needle)))
      .sort((a, b) => b.order - a.order);
  }, [catalog, started.join(','), q]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !catalog)
    return (
      <div className="loading">
        <div className="spinner" />
        Loading every Pokémon set…
      </div>
    );
  if (error && !catalog)
    return (
      <div className="error-box row">
        <span style={{ flex: 1 }}>{error}</span>
        <button className="btn small" onClick={() => refreshCatalog()}>Try again</button>
      </div>
    );
  if (!catalog) return null;

  return (
    <div>
      <div className="lib-head">
        <h1>Library</h1>
        <span className="muted small">{catalog.sets.length} sets · grouped by era</span>
        <div className="spacer" />
        <div className="search">
          <SearchIcon />
          <input className="input" placeholder="Search sets by name…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search sets" />
        </div>
      </div>

      <HomeSummary setIds={started} cached={cached} />

      {mySets.length > 0 && (
        <>
          <div className="lib-section">
            <h2>My sets</h2>
            <span className="muted small">{mySets.length} started</span>
          </div>
          <div className="mine-grid">
            {mySets.map((s) => {
              const d = cached[s.id];
              const sc = setCollectionOf(collection, s.id);
              const st = d ? computeStats(d, sc, ALL) : undefined;
              return (
                <a key={s.id} className="set-tile mine-tile" href={href.set(s.id)}>
                  <SetLogo src={s.logo} name={s.name} />
                  <div className="stats">
                    <div className="set-name">{s.name}</div>
                    {st ? (
                      <>
                        <div className="progress" title={`${st.ownedCount} of ${st.totalCount}`}>
                          <div style={{ width: `${st.pct * 100}%` }} />
                        </div>
                        <div className="kv"><span className="muted">{st.ownedCount} / {st.totalCount}{sc.copies.length > 1 ? ` · ${sc.copies.length} copies` : ''}</span><b>{pct(st.pct)}</b></div>
                        <div className="kv"><span className="muted">Value owned</span><b>{money(st.valueOwned)}</b></div>
                        <div className="kv"><span className="muted">Cost to complete</span><b>{money(st.costToComplete)}</b></div>
                        {sealedMap[s.id] !== undefined && sealedStats(sc, sealedMap[s.id]?.products).items > 0 && (
                          <div className="kv"><span className="muted">Sealed</span><b>{money(sealedStats(sc, sealedMap[s.id]?.products).value)}</b></div>
                        )}
                      </>
                    ) : (
                      <span className="muted small">Open to load prices</span>
                    )}
                  </div>
                </a>
              );
            })}
          </div>
        </>
      )}

      {groups.map((g) => (
        <section key={g.series.id}>
          <div className="lib-section">
            <h2>{g.series.name}</h2>
            <span className="muted small">{g.sets.length} {g.sets.length === 1 ? 'set' : 'sets'}</span>
          </div>
          <div className="set-grid">
            {g.sets.map((s) => (
              <a key={s.id} className="set-tile" href={href.set(s.id)} data-set={s.id}>
                <SetLogo src={s.logo} name={s.name} />
                <div className="set-name">{s.name}</div>
                <div className="set-meta">
                  {s.releaseDate && <span>{year(s.releaseDate)}</span>}
                  <span>{s.total + (SUBSETS[s.id] ?? []).reduce((a, sub) => a + (catalog.sets.find((x) => x.id === sub.id)?.total ?? 0), 0)} cards</span>
                  {(SUBSETS[s.id] ?? []).map((sub) => <span key={sub.id} className="pill">+ {sub.name}</span>)}
                  {s.isPromoSet && <span className="pill accent">Promos</span>}
                </div>
              </a>
            ))}
          </div>
        </section>
      ))}
      {!groups.length && <p className="muted">No sets match “{q}”.</p>}
    </div>
  );
}
