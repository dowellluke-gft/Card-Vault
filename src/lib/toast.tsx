// Brief undo toast — one at a time, auto-dismisses.
import { useEffect, useSyncExternalStore } from 'react';

interface Toast {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  until: number;
}

let toast: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function showToast(opts: { message: string; actionLabel?: string; onAction?: () => void; ms?: number }) {
  clearTimeout(timer);
  const ms = opts.ms ?? 5000;
  toast = { message: opts.message, actionLabel: opts.actionLabel, onAction: opts.onAction, until: Date.now() + ms };
  emit();
  timer = setTimeout(() => {
    toast = null;
    emit();
  }, ms);
}

export function dismissToast() {
  clearTimeout(timer);
  toast = null;
  emit();
}

export function ToastHost() {
  const t = useSyncExternalStore(subscribe, () => toast);
  useEffect(() => {
    // re-subscribe tick not needed; timeout clears it
  }, [t]);
  if (!t) return null;
  return (
    <div className="toast" role="status">
      <span>{t.message}</span>
      {t.actionLabel && t.onAction && (
        <button
          type="button"
          className="btn small accent"
          onClick={() => {
            t.onAction?.();
            dismissToast();
          }}
        >
          {t.actionLabel}
        </button>
      )}
      <button type="button" className="btn small ghost" aria-label="Dismiss" onClick={dismissToast}>
        ✕
      </button>
    </div>
  );
}
