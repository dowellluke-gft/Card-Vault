// Celebrations on/off preference — remembered on this device (localStorage), default on.
import { useSyncExternalStore } from 'react';

const KEY = 'cardvault:celebrations';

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

export function celebrationsEnabled(): boolean {
  return enabled;
}

export function setCelebrationsEnabled(on: boolean) {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* private mode / quota */
  }
  emit();
}

export function useCelebrationsEnabled(): boolean {
  return useSyncExternalStore(subscribe, () => enabled);
}
