import { useState } from 'react';
import { dateLabel, money, todayISO } from '../lib/format';
import { addExpense, deleteExpense, updateExpense } from '../store/collection';
import type { Expense } from '../store/types';
import { Modal } from './Modal';

export function AddExpenseModal({ setId, setName, onClose }: { setId: string | null; setName?: string; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const value = parseAmount(amount);
  const valid = value != null && value > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date);
  return (
    <Modal title="Add expense" onClose={onClose}>
      <p className="muted small" style={{ marginTop: 0 }}>
        {setId ? <>Counts toward <b>{setName}</b>.</> : 'A general expense (not tied to one set). It counts in your overall totals.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          addExpense({ amount: value!, date, note: note.trim() || undefined, setId });
          onClose();
        }}
        className="form"
      >
        <label>
          Amount (USD)
          <input className="input" inputMode="decimal" placeholder="e.g. 143.99" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />
        </label>
        <label>
          Date
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label>
          Note <span className="muted small">(optional)</span>
          <input className="input" placeholder="e.g. Booster box from local shop" value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!valid}>Save expense</button>
        </div>
      </form>
    </Modal>
  );
}

function parseAmount(s: string): number | null {
  const n = Number(s.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** Inline list of expenses with edit + delete. */
export function ExpenseList({ expenses, setNames }: { expenses: Expense[]; setNames?: Record<string, string> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ amount: '', date: '', note: '' });
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const sorted = [...expenses].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  if (!sorted.length) return <p className="muted small" style={{ margin: '4px 0' }}>No expenses yet. Use “Add expense” to log what you've spent.</p>;
  return (
    <div className="expense-list">
      <table className="table">
        <thead>
          <tr><th>Date</th>{setNames && <th>Set</th>}<th>Note</th><th className="num">Amount</th><th /></tr>
        </thead>
        <tbody>
          {sorted.map((e) =>
            editing === e.id ? (
              <tr key={e.id}>
                <td><input className="input" type="date" value={draft.date} onChange={(ev) => setDraft({ ...draft, date: ev.target.value })} aria-label="Date" /></td>
                {setNames && <td className="muted">{e.setId ? setNames[e.setId] ?? e.setId : 'General'}</td>}
                <td><input className="input" value={draft.note} onChange={(ev) => setDraft({ ...draft, note: ev.target.value })} aria-label="Note" /></td>
                <td className="num"><input className="input" style={{ width: 100, textAlign: 'right' }} inputMode="decimal" value={draft.amount} onChange={(ev) => setDraft({ ...draft, amount: ev.target.value })} aria-label="Amount" /></td>
                <td className="actions">
                  <button
                    className="btn small primary"
                    onClick={() => {
                      const a = parseAmount(draft.amount);
                      if (a == null || a <= 0) return;
                      updateExpense(e.id, { amount: a, date: draft.date || e.date, note: draft.note.trim() || undefined });
                      setEditing(null);
                    }}
                  >
                    Save
                  </button>
                  <button className="btn small" onClick={() => setEditing(null)}>Cancel</button>
                </td>
              </tr>
            ) : (
              <tr key={e.id}>
                <td>{dateLabel(e.date + 'T12:00:00')}</td>
                {setNames && <td className="muted">{e.setId ? setNames[e.setId] ?? e.setId : 'General'}</td>}
                <td>{e.note ?? <span className="muted">—</span>}</td>
                <td className="num"><b>{money(e.amount)}</b></td>
                <td className="actions">
                  {confirmDel === e.id ? (
                    <>
                      <button className="btn small danger" onClick={() => { deleteExpense(e.id); setConfirmDel(null); }}>Delete</button>
                      <button className="btn small" onClick={() => setConfirmDel(null)}>Keep</button>
                    </>
                  ) : (
                    <>
                      <button className="btn small ghost" onClick={() => { setEditing(e.id); setDraft({ amount: String(e.amount), date: e.date, note: e.note ?? '' }); }}>Edit</button>
                      <button className="btn small ghost danger" onClick={() => setConfirmDel(e.id)}>Delete</button>
                    </>
                  )}
                </td>
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Spent / market value / net gain-loss trio, shared by the set and home summaries. */
export function GainLoss({ spent, value, onToggleList, listOpen }: { spent: number; value: number; onToggleList: () => void; listOpen: boolean }) {
  const net = value - spent;
  const pctVal = spent > 0 ? net / spent : null;
  const cls = net > 0 ? 'gain' : net < 0 ? 'loss' : '';
  return (
    <>
      <div className="stat">
        <span className="lbl">Total spent</span>
        <button className="val" onClick={onToggleList} aria-expanded={listOpen} title="Show expense entries">
          {money(spent)} <span style={{ fontSize: 12 }}>{listOpen ? '▴' : '▾'}</span>
        </button>
        <span className="sub">click to {listOpen ? 'hide' : 'see / edit'} entries</span>
      </div>
      <div className="stat">
        <span className="lbl">Net gain / loss</span>
        <span className={`val ${cls}`}>
          {net > 0 ? '▲ +' : net < 0 ? '▼ −' : ''}
          {money(Math.abs(net))}
        </span>
        <span className={`sub ${cls}`}>{pctVal == null ? 'add expenses to see %' : `${net >= 0 ? '+' : '−'}${Math.abs(pctVal * 100).toFixed(1)}% vs. spent`}</span>
      </div>
    </>
  );
}
