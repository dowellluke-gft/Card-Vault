import { useEffect, useState } from 'react';

/** Persist a JSON-serializable value in sessionStorage for the browser tab. */
export function loadSessionJson<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) } as T;
  } catch {
    return fallback;
  }
}

export function saveSessionJson(key: string, value: unknown): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota — ignore */
  }
}

/** useState that rehydrates from sessionStorage and writes back on change. */
export function useSessionState<T extends object>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [state, setState] = useState<T>(() => loadSessionJson(key, initial));
  useEffect(() => {
    saveSessionJson(key, state);
  }, [key, state]);
  return [state, setState];
}
