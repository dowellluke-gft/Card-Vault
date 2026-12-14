import { useState } from 'react';
import { addCopy, copyHasData, removeCopy, renameCopy, setCopyCount } from '../store/collection';
import { MAX_COPIES, type SetCollection } from '../store/types';
import { ALL, BULK, type CopyView } from '../store/stats';
import { Modal } from './Modal';

export function CopySwitcher({ sc, view, onChange, onManage }: { sc: SetCollection; view: CopyView; onChange: (v: CopyView) => void; onManage: () => void }) {
  const multi = sc.copies.length > 1;
  return (
    <div className="row">
      <div className="seg" role="tablist" aria-label="Choose copy">
        {multi && (
          <button role="tab" aria-selected={view === ALL} className={view === ALL ? 'on' : ''} onClick={() => onChange(ALL)}>
            All copies
          </button>
        )}
        {sc.copies.map((c) => (
          <button key={c.id} role="tab" aria-selected={view === c.id} className={view === c.id ? 'on' : ''} onClick={() => onChange(c.id)}>
            {c.name || 'Untitled'}
          </button>
        ))}
        <button
          role="tab"
          aria-selected={view === BULK}
          className={view === BULK ? 'on' : ''}
          onClick={() => onChange(BULK)}
          title="Spare cards: binder extras and scanned bulk for this set"
        >
          Bulk
        </button>
      </div>
      <button className="btn small" onClick={onManage}>
        {multi ? `Manage copies (${sc.copies.length})` : 'Building more than one? Add copies'}
      </button>
    </div>
  );
}

export function ManageCopies({ setId, sc, onClose }: { setId: string; sc: SetCollection; onClose: () => void }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState<number | null>(null);

  const requestCount = (n: number) => {
    const dropping = sc.copies.slice(n);
    if (dropping.some((c) => copyHasData(sc, c.id))) setPendingCount(n);
    else setCopyCount(setId, n);
  };

  return (
    <Modal title="Copies of this set" onClose={onClose}>
      <p className="muted small" style={{ marginTop: 0 }}>
        Each copy is its own binder with its own owned/missing cards. Adding or removing a copy never changes the others.
      </p>
      <div className="row" style={{ marginBottom: 12 }}>
        <label htmlFor="copycount" style={{ fontWeight: 600 }}>How many copies are you building?</label>
        <select id="copycount" className="select" value={sc.copies.length} onChange={(e) => requestCount(Number(e.target.value))}>
          {Array.from({ length: MAX_COPIES }, (_, i) => (
            <option key={i + 1} value={i + 1}>{i + 1}</option>
          ))}
        </select>
      </div>
      {pendingCount != null && (
        <div className="error-box" style={{ marginBottom: 12 }}>
          Going down to {pendingCount} will delete the cards marked in{' '}
          {sc.copies.slice(pendingCount).filter((c) => copyHasData(sc, c.id)).map((c) => `“${c.name}”`).join(', ')}.
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn small danger" onClick={() => { setCopyCount(setId, pendingCount); setPendingCount(null); }}>Yes, remove</button>
            <button className="btn small" onClick={() => setPendingCount(null)}>Cancel</button>
          </div>
        </div>
      )}
      {sc.copies.map((c, i) => (
        <div key={c.id} className="check-row">
          <span className="muted small" style={{ width: 18 }}>{i + 1}</span>
          <input
            className="input"
            style={{ flex: 1 }}
            value={c.name}
            aria-label={`Name of copy ${i + 1}`}
            onChange={(e) => renameCopy(setId, c.id, e.target.value)}
            onBlur={(e) => !e.target.value.trim() && renameCopy(setId, c.id, `Copy ${i + 1}`)}
          />
          {sc.copies.length > 1 &&
            (confirming === c.id ? (
              <>
                <button className="btn small danger" onClick={() => { removeCopy(setId, c.id); setConfirming(null); }}>Delete</button>
                <button className="btn small" onClick={() => setConfirming(null)}>Keep</button>
              </>
            ) : (
              <button
                className="btn small ghost danger"
                aria-label={`Remove ${c.name}`}
                onClick={() => (copyHasData(sc, c.id) ? setConfirming(c.id) : removeCopy(setId, c.id))}
              >
                Remove
              </button>
            ))}
        </div>
      ))}
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn" disabled={sc.copies.length >= MAX_COPIES} onClick={() => addCopy(setId)}>+ Add a copy</button>
        <div className="spacer" />
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
