import type { SetData } from '../data/types';
import type { SetLoadState } from '../lib/useSetData';
import { pct } from '../lib/format';
import type { SetCollection } from '../store/types';
import { ALL, computeStats, type CopyView } from '../store/stats';

export function SummaryBar({ data, sc, view }: { setId: string; data: SetData; sc: SetCollection; view: CopyView; setState: SetLoadState }) {
  const st = computeStats(data, sc, view);
  return (
    <div className="summary card" aria-label="Set summary">
      <div className="summary-stats">
        <div className="stat">
          <span className="lbl">Cards owned{view === ALL ? ' (all copies)' : ''}</span>
          <span className="val">{st.ownedCount.toLocaleString()} <span className="muted" style={{ fontSize: 14 }}>of {st.totalCount.toLocaleString()}</span></span>
          <div className="progress"><div style={{ width: `${st.pct * 100}%` }} /></div>
          <span className="sub">{pct(st.pct)} complete</span>
        </div>
      </div>
      {view === ALL && sc.copies.length > 1 && (
        <div className="copy-progress" aria-label="Progress per copy">
          {st.perCopy.map((c) => (
            <span key={c.id} className="cp">
              <b>{c.name}:</b> {pct(c.pct)}
              <span className="progress"><div style={{ width: `${c.pct * 100}%` }} /></span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
