import { useEffect, useState } from 'react';
import { getSealedFromMemory, loadSealed, type SealedData } from '../data/sealed';

/** Sealed products for one set (undefined while loading, null when none are published). */
export function useSealed(setId: string | undefined): SealedData | null | undefined {
  const [data, setData] = useState<SealedData | null | undefined>(() => (setId ? getSealedFromMemory(setId) : undefined));
  useEffect(() => {
    if (!setId) return;
    let alive = true;
    loadSealed(setId).then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [setId]);
  return data;
}

/** Sealed products for several sets at once (for home-screen totals). */
export function useSealedMany(setIds: string[]): Record<string, SealedData | null> {
  const [map, setMap] = useState<Record<string, SealedData | null>>({});
  const key = setIds.join(',');
  useEffect(() => {
    let alive = true;
    Promise.all(setIds.map(async (id) => [id, await loadSealed(id)] as const)).then((pairs) => alive && setMap(Object.fromEntries(pairs)));
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return map;
}
