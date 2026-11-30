import { useState } from 'react';
import type { SetData } from '../data/types';
import type { SetLoadState } from '../lib/useSetData';
import { dateLabel, money, pct } from '../lib/format';
import { useCollection } from '../store/collection';
import type { SetCollection } from '../store/types';
import { ALL, computeStats, sealedStats, spentFor, type CopyView } from '../store/stats';
import type { SealedData } from '../data/sealed';
import { valueHistory } from '../store/snapshots';
import { AddExpenseModal, ExpenseList, GainLoss } from './Expenses';
import { ValueChart } from './ValueChart';
import { PlusIcon, RefreshIcon } from './Icons';

export const SERIES_VALUE = '#257de0';
export const SERIES_SPENT = '#f47230';

export function SummaryBar({
  setId,
  data,
  sc,
  view,
  setState,
  sealed,
}: {
  setId: string;
  data: SetData;
  sc: SetCollection;
  view: CopyView;
  setState: SetLoadState;
  sealed?: SealedData | null;
}) {
  const collection = useCollection();
  const [adding, setAdding] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const st = computeStats(data, sc, view);
  const all = view === ALL ? st : computeStats(data, sc, ALL);
  const sealedSt = sealedStats(sc, sealed?.products);
  // What you hold in this set: every copy's cards (+ extras) plus sealed products.
  const holdings = all.valueOwned + sealedSt.value;
  const expenses = collection.expenses.filter((e) => e.setId === setId);
  const spent = spentFor(collection.expenses, setId);
  const multi = sc.copies.length > 1;

  const history = valueHistory(collection.snapshots, setId);
  const today = new Date(new Date().toDateString()).getTime();
  const withToday = [...history.filter((p) => p.at !== today), { at: today, value: Math.round(holdings * 100) / 100 }];
  const spentSeries = spentOverTime(expenses, withToday.map((p) => p.at));

  return (
    <div className="summary card" aria-label="Set summary">
      <div className="summary-stats">
        <div className="stat">
          <span className="lbl">Cards owned{view === ALL ? ' (all copies)' : ''}</span>
          <span className="val">
            {st.ownedCount.toLocaleString()} <span className="muted" style={{ fontSize: 14 }}>of {st.totalCount.toLocaleString()}</span>
          </span>
          <div className="progress"><div style={{ width: `${st.pct * 100}%` }} /></div>
          <span className="sub">{pct(st.pct)} complete</span>
        </div>
        <div className="stat">
          <span className="lbl">Value owned</span>
          <span className="val">{money(st.valueOwned)}</span>
          <span className="sub">{view === ALL && st.extrasCount ? `incl. ${st.extrasCount} extras (${money(st.extrasValue)})` : 'market value'}</span>
        </div>
        <div className="stat">
          <span className="lbl">Cost to complete</span>
          <span className="val">{money(st.costToComplete)}</span>
          <span className="sub">{view === ALL && multi ? 'price × copies still needed' : 'buy everything missing'}</span>
        </div>
        <div className="stat">
          <span className="lbl">Complete set value</span>
          <span className="val">{money(st.completeValue)}</span>
          <span className="sub">{view === ALL && multi ? `× ${sc.copies.length} copies` : 'every slot filled'}</span>
        </div>
        {sealedSt.items > 0 && (
          <div className="stat">
            <span className="lbl">Sealed value</span>
            <span className="val">{money(sealedSt.value)}</span>
            <span className="sub">{sealedSt.items} sealed {sealedSt.items === 1 ? 'item' : 'items'}{sealedSt.unpriced ? ` (${sealedSt.unpriced} unpriced)` : ''}</span>
          </div>
        )}
        <GainLoss spent={spent} value={holdings} listOpen={listOpen} onToggleList={() => setListOpen(!listOpen)} />
      </div>

      {listOpen && (
        <div className="inset">
          <ExpenseList expenses={expenses} />
        </div>
      )}

      {view === ALL && multi && (
        <div className="copy-progress" aria-label="Progress per copy">
          {st.perCopy.map((c) => (
            <span key={c.id} className="cp">
              <b>{c.name}:</b> {pct(c.pct)}
              <span className="progress"><div style={{ width: `${c.pct * 100}%` }} /></span>
            </span>
          ))}
        </div>
      )}

      <div className="row summary-foot">
        <button className="btn small" onClick={() => setAdding(true)}><PlusIcon /> Add expense</button>
        <button className="btn small" onClick={() => setChartOpen(!chartOpen)}>{chartOpen ? 'Hide' : 'Show'} value history</button>
        <div className="spacer" />
        <span className="muted small" title="TCGplayer market price, USD">
          Prices: TCGplayer market (USD) · updated {dateLabel(data.pricesUpdatedAt)}
          {st.unpriced > 0 && ` · ${st.unpriced} slots have no price`}
        </span>
        <button className="btn small" onClick={() => setState.refresh()} disabled={setState.refreshing}>
          <RefreshIcon /> {setState.refreshing ? (setState.progress?.label ?? 'Refreshing…') : 'Refresh prices'}
        </button>
      </div>
      {!!data.incompleteCards && (
        <div className="suggest">
          {data.incompleteCards} card{data.incompleteCards === 1 ? '' : 's'} didn't fully load last time (the card service was busy), so some variants or prices may be missing.
          Click <b>Refresh prices</b> to fix.
        </div>
      )}
      {(view !== ALL && multi) || sealedSt.items > 0 ? (
        <div className="muted small">
          Gain/loss compares this set's expenses with everything you hold for it{multi ? ' (all copies' : ' (cards'}
          {sealedSt.items > 0 ? ' plus sealed products)' : ')'}.
        </div>
      ) : null}

      {chartOpen && (
        <div className="inset">
          <ValueChart
            series={[
              { name: 'Market value of what I own', color: SERIES_VALUE, points: withToday },
              ...(expenses.length ? [{ name: 'Total spent', color: SERIES_SPENT, dashed: true, step: true, points: spentSeries }] : []),
            ]}
          />
        </div>
      )}

      {adding && <AddExpenseModal setId={setId} setName={data.name} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Cumulative spend at each chart day. */
export function spentOverTime(expenses: { amount: number; date: string }[], days: number[]) {
  return days.map((d) => ({
    at: d,
    value: Math.round(expenses.filter((e) => new Date(e.date + 'T00:00:00').getTime() <= d).reduce((a, e) => a + e.amount, 0) * 100) / 100,
  }));
}
