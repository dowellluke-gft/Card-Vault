// Value history: one snapshot per set per day, taken whenever prices are refreshed.
import type { SetData } from '../data/types';
import { addSnapshot, getState, setCollectionOf, startedSetIds } from './collection';
import { ALL, computeStats, sealedStats } from './stats';
import { getSealedFromMemory } from '../data/sealed';
import type { Snapshot } from './types';

export function recordSnapshot(data: SetData) {
  const s = getState();
  const sc = setCollectionOf(s, data.id);
  const st = computeStats(data, sc, ALL);
  addSnapshot({
    at: Date.now(),
    setId: data.id,
    valueOwned: round(st.valueOwned),
    sealedValue: round(sealedStats(sc, getSealedFromMemory(data.id)?.products).value),
    completeValue: round(st.completeValue),
    costToComplete: round(st.costToComplete),
    ownedCount: st.ownedCount,
    totalCount: st.totalCount,
  });
}

const round = (n: number) => Math.round(n * 100) / 100;
const dayKey = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export interface HistoryPoint {
  at: number;
  value: number;
}

/** Per-day value for one set, or summed across all started sets (carrying each set's latest value forward). */
export function valueHistory(snapshots: Snapshot[], setId: string | null): HistoryPoint[] {
  const ids = setId ? [setId] : startedSetIds(getState());
  const relevant = snapshots.filter((s) => ids.includes(s.setId)).sort((a, b) => a.at - b.at);
  const days = [...new Set(relevant.map((s) => dayKey(s.at)))].sort((a, b) => a - b);
  const latest = new Map<string, number>();
  const out: HistoryPoint[] = [];
  let i = 0;
  for (const day of days) {
    while (i < relevant.length && dayKey(relevant[i].at) <= day) {
      latest.set(relevant[i].setId, relevant[i].valueOwned + (relevant[i].sealedValue ?? 0));
      i++;
    }
    out.push({ at: day, value: round([...latest.values()].reduce((a, b) => a + b, 0)) });
  }
  return out;
}
