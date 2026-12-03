// "Are you sure?" before cards are added to or removed from a binder. Can be switched off ("Don't ask again")
// and back on from the binder toolbar; the choice is remembered on this device.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Modal } from '../components/Modal';

const KEY = 'cardvault:confirmChanges';
interface Ask {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

let pending: Ask | null = null;
let enabled = (() => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
})();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function setConfirmChanges(on: boolean) {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* ignore */
  }
  emit();
}

export function useConfirmChanges(): boolean {
  return useSyncExternalStore(subscribe, () => enabled);
}

/** Resolves true when the change should go ahead (immediately if confirmations are switched off). */
export function confirmChange(opts: { title: string; message: string; confirmLabel: string; danger?: boolean }): Promise<boolean> {
  if (!enabled) return Promise.resolve(true);
  if (pending) pending.resolve(false);
  return new Promise((resolve) => {
    pending = { ...opts, resolve };
    emit();
  });
}

/** Rendered once in the app. */
export function ConfirmHost() {
  const ask = useSyncExternalStore(subscribe, () => pending);
  const [dontAsk, setDontAsk] = useState(false);
  useEffect(() => setDontAsk(false), [ask]);
  if (!ask) return null;
  const finish = (ok: boolean) => {
    if (ok && dontAsk) setConfirmChanges(false);
    pending = null;
    emit();
    ask.resolve(ok);
  };
  return (
    <Modal title={ask.title} onClose={() => finish(false)}>
      <p style={{ marginTop: 0 }}>{ask.message}</p>
      <label className="row small muted" style={{ gap: 6, marginBottom: 14 }}>
        <input type="checkbox" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} />
        Don’t ask again on this device
      </label>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={() => finish(false)}>Cancel</button>
        <button className={`btn ${ask.danger ? 'danger' : 'primary'}`} autoFocus onClick={() => finish(true)}>
          {ask.confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
