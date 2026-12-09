// "Use AI to identify cards" — remembered on this device, default on.
import { useSyncExternalStore } from 'react';

const KEY = 'cardvault:ai-identify';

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

export function aiIdentifyEnabled(): boolean {
  return enabled;
}

export function setAiIdentifyEnabled(on: boolean) {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* private mode / quota */
  }
  emit();
}

export function useAiIdentifyEnabled(): boolean {
  return useSyncExternalStore(subscribe, () => enabled);
}
