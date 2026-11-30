import { useState } from 'react';
import type { SetData } from '../data/types';
import { money, pct } from '../lib/format';
import { refreshSetPrices, useBackgroundPriceUpdates } from '../lib/useSetData';
import { useCatalog } from '../lib/useCatalog';
import { setCollectionOf, useCollection } from '../store/collection';
import { ALL, computeStats, sealedStats, spentFor } from '../store/stats';
import { useSealedMany } from '../lib/useSealed';
import { valueHistory } from '../store/snapshots';
import { AddExpenseModal, ExpenseList, GainLoss } from './Expenses';
import { ValueChart } from './ValueChart';
import { PlusIcon, RefreshIcon } from './Icons';
import { SERIES_SPENT, SERIES_VALUE, spentOverTime } from './SummaryBar';

/** Grand totals across every set you've started (the home screen). */
export function HomeSummary({ setIds, cached }: { setIds: string[]; cached: Record<string, SetData> }) {
  const collection = useCollection();
  const { catalog } = useCatalog();
  const [adding, setAdding] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const sealedMap = useSealedMany(setIds);
  const startedSummaries = (catalog?.sets ?? []).filter((s) => setIds.includes(s.id));
  const autoStatus = useBackgroundPriceUpdates(startedSummaries);

  let owned = 0, total = 0, value = 0, toComplete = 0, complete = 0, sealedValue = 0, sealedItems = 0;
  for (const id of setIds) {
    const ss = sealedStats(setCollectionOf(collection, id), sealedMap[id]?.products);
    sealedValue += ss.value;
    sealedItems += ss.items;
  }
  for (const id of setIds) {
    const d = cached[id];
    if (!d) continue;
    const st = computeStats(d, setCollectionOf(collection, id), ALL);
    owned += st.ownedCount;
    total += st.totalCount;
    value += st.valueOwned;
    toComplete += st.costToComplete;
    complete += st.completeValue;
  }
  const spent = spentFor(collection.expenses, null);
  if (!setIds.length && !collection.expenses.length) {
    return (
      <div className="card welcome">
        <b>Welcome to Card Vault!</b> Open any set below and tap cards to mark the ones you own. Sets you start appear at the top under “My sets”,
        with totals across your whole collection here.
      </div>
    );
  }

  const setNames = Object.fromEntries((catalog?.sets ?? []).map((s) => [s.id, s.name]));
  const history = valueHistory(collection.snapshots, null);
  const today = new Date(new Date().toDateString()).getTime();
  const holdings = value + sealedValue;
  const withToday = [...history.filter((p) => p.at !== today), { at: today, value: Math.round(holdings * 100) / 100 }];

  const refreshAll = async () => {
    const sums = setIds.map((id) => catalog?.sets.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => !!s);
    for (let i = 0; i < sums.length; i++) {
      setRefreshing(`Refreshing ${sums[i].name} (${i + 1} of ${sums.length})…`);
      try {
        await refreshSetPrices(sums[i]);
      } catch {
        /* keep going; old prices stay */
      }
    }
    setRefreshing(null);
  };

  return (
    <div className="summary card" aria-label="Collection totals">
      <div className="row"><h2>My collection</h2><span className="muted small">all started sets & all copies</span></div>
      <div className="summary-stats">
        <div className="stat">
          <span className="lbl">Cards owned</span>
          <span className="val">{owned.toLocaleString()} <span className="muted" style={{ fontSize: 14 }}>of {total.toLocaleString()}</span></span>
          <div className="progress"><div style={{ width: `${total ? (owned / total) * 100 : 0}%` }} /></div>
          <span className="sub">{pct(total ? owned / total : 0)} complete</span>
        </div>
        <div className="stat"><span className="lbl">Value owned</span><span className="val">{money(value)}</span><span className="sub">market value</span></div>
        <div className="stat"><span className="lbl">Cost to complete</span><span className="val">{money(toComplete)}</span><span className="sub">every copy of every started set</span></div>
        <div className="stat"><span className="lbl">Complete value</span><span className="val">{money(complete)}</span><span className="sub">all started sets, all copies</span></div>
        {sealedItems > 0 && (
          <div className="stat"><span className="lbl">Sealed value</span><span className="val">{money(sealedValue)}</span><span className="sub">{sealedItems} sealed {sealedItems === 1 ? 'item' : 'items'}</span></div>
        )}
        <GainLoss spent={spent} value={holdings} listOpen={listOpen} onToggleList={() => setListOpen(!listOpen)} />
      </div>
      {listOpen && <div className="inset"><ExpenseList expenses={collection.expenses} setNames={setNames} /></div>}
      <div className="row summary-foot">
        <button className="btn small" onClick={() => setAdding(true)}><PlusIcon /> Add expense</button>
        <button className="btn small" onClick={() => setChartOpen(!chartOpen)}>{chartOpen ? 'Hide' : 'Show'} value history</button>
        <div className="spacer" />
        {autoStatus ? (
          <span className="muted small"><span className="spinner tiny" /> {autoStatus}</span>
        ) : (
          setIds.some((id) => !cached[id]) && <span className="muted small">Some sets haven't loaded prices yet.</span>
        )}
        <button className="btn small" onClick={refreshAll} disabled={!!refreshing || !setIds.length}>
          <RefreshIcon /> {refreshing ?? 'Refresh all prices'}
        </button>
      </div>
      {chartOpen && (
        <div className="inset">
          <ValueChart
            series={[
              { name: 'Market value of what I own', color: SERIES_VALUE, points: withToday },
              ...(collection.expenses.length ? [{ name: 'Total spent', color: SERIES_SPENT, dashed: true, step: true, points: spentOverTime(collection.expenses, withToday.map((p) => p.at)) }] : []),
            ]}
          />
        </div>
      )}
      {adding && <AddExpenseModal setId={null} onClose={() => setAdding(false)} />}
    </div>
  );
}
