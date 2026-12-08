import { useEffect, useState } from 'react';

const listeners = new Set<(open: boolean) => void>();
let open = false;

export function openScanCards() {
  open = true;
  listeners.forEach((listener) => listener(true));
}

export function closeScanCards() {
  open = false;
  listeners.forEach((listener) => listener(false));
}

export function useScanOpen() {
  const [on, setOn] = useState(open);
  useEffect(() => {
    const listener = (next: boolean) => setOn(next);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return on;
}
