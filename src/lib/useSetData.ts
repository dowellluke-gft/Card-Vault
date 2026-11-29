import { useCallback, useEffect, useState } from 'react';
import { fetchSet, getCachedSet } from '../data/setData';
import type { SetData, SetSummary } from '../data/types';

/** In-memory copy of every set opened this session, shared across screens. */
const memory = new Map<string, SetData>();
const listeners = new Set<(id: string) => void>();

export function rememberSet(d: SetData) {
  memory.set(d.id, d);
  listeners.forEach((l) => l(d.id));
}

export function getRemembered(id: string) {
  return memory.get(id);
}

export interface SetLoadState {
  data?: SetData;
  loading: boolean;
  progress?: { done: number; total: number; label: string };
  error?: string;
  refreshing: boolean;
  refresh: () => Promise<void>;
}

export function useSetData(summary: SetSummary | undefined): SetLoadState {
  const [data, setData] = useState<SetData | undefined>(() => (summary ? memory.get(summary.id) : undefined));
  const [loading, setLoading] = useState(!data);
  const [refreshing, setRefreshing] = useState(false);
  const [progress, setProgress] = useState<SetLoadState['progress']>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!summary) return;
    let alive = true;
    const mem = memory.get(summary.id);
    if (mem) {
      setData(mem);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(undefined);
    (async () => {
      try {
        const cached = await getCachedSet(summary.id);
        const d = cached ?? (await fetchSet(summary, (done, total, label) => alive && setProgress({ done, total, label })));
        rememberSet(d);
        if (alive) setData(d);
      } catch (e) {
        if (alive) setError(`Couldn't load this set (${(e as Error).message}). Check your connection and try again.`);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [summary?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(async () => {
    if (!summary) return;
    setRefreshing(true);
    setError(undefined);
    try {
      const d = await fetchSet(summary, (done, total, label) => setProgress({ done, total, label }));
      rememberSet(d);
      setData(d);
    } catch (e) {
      setError(`Price refresh failed (${(e as Error).message}). Your previous prices are still shown.`);
    } finally {
      setRefreshing(false);
      setProgress(undefined);
    }
  }, [summary]);

  return { data, loading, progress, error, refreshing, refresh };
}

/** Loads cached data (no network) for several sets — used for home-screen totals. */
export function useCachedSets(ids: string[]): Record<string, SetData> {
  const [map, setMap] = useState<Record<string, SetData>>({});
  const idKey = ids.join(',');
  useEffect(() => {
    let alive = true;
    (async () => {
      const out: Record<string, SetData> = {};
      for (const id of ids) {
        const d = memory.get(id) ?? (await getCachedSet(id));
        if (d) {
          memory.set(id, d);
          out[id] = d;
        }
      }
      if (alive) setMap(out);
    })();
    const l = (id: string) => {
      if (ids.includes(id)) setMap((m) => ({ ...m, [id]: memory.get(id)! }));
    };
    listeners.add(l);
    return () => {
      alive = false;
      listeners.delete(l);
    };
  }, [idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return map;
}
