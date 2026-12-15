import { useRef, useState } from 'react';
import { useCatalog } from '../lib/useCatalog';
import { getRemembered } from '../lib/useSetData';
import { getCachedSet } from '../data/setData';
import { loadSealed } from '../data/sealed';
import { download } from '../lib/csv';
import { money, todayISO } from '../lib/format';
import { getState, replaceCollection, useStoreStatus } from '../store/collection';
import { exportCsv, exportJson, ImportError, mergeCollections, parseBackup, summarize } from '../store/backup';
import type { CollectionState } from '../store/types';
import type { SetData } from '../data/types';
import { Modal } from './Modal';

export function BackupModal({ onClose }: { onClose: () => void }) {
  const { catalog } = useCatalog();
  const { adapterName } = useStoreStatus();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; state: CollectionState } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const setNames = Object.fromEntries((catalog?.sets ?? []).map((s) => [s.id, s.name]));
  const current = summarize(getState());

  const doExportJson = () => download(`card-vault-backup-${todayISO()}.json`, exportJson(getState(), setNames), 'application/json');
  const doExportCsv = async () => {
    const state = getState();
    const data: Record<string, SetData> = {};
    for (const id of Object.keys(state.sets)) {
      const d = getRemembered(id) ?? (await getCachedSet(id));
      if (d) data[id] = d;
    }
    const sealedNames: Record<string, Record<string, string>> = {};
    for (const id of Object.keys(state.sets)) {
      if (!Object.keys(state.sets[id].sealed ?? {}).length) continue;
      const sd = await loadSealed(id);
      sealedNames[id] = Object.fromEntries((sd?.products ?? []).map((p) => [String(p.id), p.name]));
    }
    download(`card-vault-collection-${todayISO()}.csv`, exportCsv(state, setNames, data, sealedNames));
  };

  const onFile = async (f: File | undefined) => {
    setError(null);
    setDone(null);
    if (!f) return;
    try {
      const text = await f.text();
      setPending({ name: f.name, state: parseBackup(text, f.name) });
    } catch (e) {
      setError(e instanceof ImportError ? e.message : `Couldn't read that file (${(e as Error).message}).`);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const apply = async (mode: 'merge' | 'replace') => {
    if (!pending) return;
    const cur = getState();
    const next =
      mode === 'merge'
        ? mergeCollections(cur, pending.state)
        : {
            ...pending.state,
            // a CSV has no settings / value history — keep yours
            settings: pending.state.settings ?? cur.settings,
            snapshots: pending.state.snapshots.length ? pending.state.snapshots : cur.snapshots,
          };
    await replaceCollection(next, {
      note: mode === 'merge' ? 'Merged backup into collection' : 'Replaced collection from backup',
    });
    const s = summarize(next);
    setDone(`${mode === 'merge' ? 'Merged' : 'Imported'} — you now have ${s.cards.toLocaleString()} cards marked across ${s.sets} sets and ${s.expenses} expenses.`);
    setPending(null);
  };

  const inc = pending ? summarize(pending.state) : null;

  return (
    <Modal title="Backup & move to another device" onClose={onClose}>
      <p className="muted small" style={{ marginTop: 0 }}>
        Your collection saves automatically on {adapterName.toLowerCase()} ({current.cards.toLocaleString()} cards marked in {current.sets} sets, {current.expenses} expenses).
        Export a backup now and then, or to move to another computer or phone.
      </p>
      <h3 className="dh">Export</h3>
      <div className="row">
        <button className="btn primary" onClick={doExportJson}>Download backup (JSON)</button>
        <button className="btn" onClick={doExportCsv}>Download spreadsheet (CSV)</button>
      </div>
      <p className="muted small">JSON is the complete backup (includes value history). CSV opens in Excel/Google Sheets: one row per card per copy, plus extras and expenses.</p>

      <h3 className="dh">Import</h3>
      <input ref={fileRef} type="file" accept=".json,.csv,application/json,text/csv" style={{ display: 'none' }} onChange={(e) => onFile(e.target.files?.[0])} aria-label="Choose backup file" />
      <button className="btn" onClick={() => fileRef.current?.click()}>Choose a backup file…</button>
      {error && <div className="error-box" style={{ marginTop: 10 }}>{error}</div>}
      {done && <div className="suggest" style={{ marginTop: 10, background: 'var(--good-bg)', borderColor: '#b5e2c8', color: '#145c38' }}>✓ {done}</div>}
      {pending && inc && (
        <div className="inset" style={{ marginTop: 10 }}>
          <b>{pending.name}</b>
          <div className="small" style={{ margin: '6px 0 10px' }}>
            {inc.sets} sets · {inc.copies} copies · {inc.cards.toLocaleString()} cards marked · {inc.extras} extras · {inc.sealed} sealed · {inc.expenses} expenses ({money(inc.spent)})
          </div>
          <div className="row">
            <button className="btn primary" onClick={() => apply('merge')} title="Keep everything you have and add what's in the file">Merge with my collection</button>
            <button className="btn danger" onClick={() => apply('replace')} title="Replace your collection with the file">Replace my collection</button>
            <button className="btn ghost" onClick={() => setPending(null)}>Cancel</button>
          </div>
          <p className="muted small" style={{ marginBottom: 0 }}>Merge keeps everything you have and adds what's in the file. Replace swaps your collection for the file's contents.</p>
        </div>
      )}
    </Modal>
  );
}
