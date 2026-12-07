import { useCallback, useEffect, useState } from 'react';
import { fetchSet, getAnyCachedSet, getCachedSet, SET_SCHEMA } from '../data/setData';
import type { SetData, SetSummary } from '../data/types';
import { recordSnapshot } from '../store/snapshots';
import { migrateSlotKeys } from '../store/collection';
import { refreshAddedCards } from './addedCards';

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

/** Set ids held in the session memory map (opened this visit). */
export function rememberedSetIds(): string[] {
  return [...memory.keys()];
}

/** Subscribe to set-memory changes (for global search coverage). */
export function subscribeRemembered(listener: (id: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface SetLoadState {
  data?: SetData;
  loading: boolean;
  progress?: { done: number; total: number; label: string };
  error?: string;
  refreshing: boolean;
  refresh: () => Promise<SetData | undefined>;
  retry: () => void;
}

export function useSetData(summary: SetSummary | undefined): SetLoadState {
  const [data, setData] = useState<SetData | undefined>(() => (summary ? memory.get(summary.id) : undefined));
  const [loading, setLoading] = useState(!data);
  const [refreshing, setRefreshing] = useState(false);
  const [progress, setProgress] = useState<SetLoadState['progress']>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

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
        let d: SetData;
        try {
          d = cached ?? (await fetchSet(summary, (done, total, label) => alive && setProgress({ done, total, label })));
        } catch (e) {
          // The card database is unreachable: keep using the copy saved on this device if there is one.
          const older = await getAnyCachedSet(summary.id);
          if (!older) throw e;
          d = older;
          if (alive) setError('Couldn’t reach the card database just now — showing the copy saved on this device. It updates automatically later.');
        }
        migrateSlotKeys(d.id, new Set(d.slots.map((x) => x.key)), d.setWideStamps);
        rememberSet(d);
        if (!cached) recordSnapshot(d); // first download counts as a price refresh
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
  }, [summary?.id, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  const refresh = useCallback(async () => {
    if (!summary) return;
    setRefreshing(true);
    setError(undefined);
    try {
      const d = await fetchSet(summary, (done, total, label) => setProgress({ done, total, label }));
      setProgress({ done: 1, total: 1, label: 'Refreshing added cards…' });
      await refreshAddedCards(d.id);
      migrateSlotKeys(d.id, new Set(d.slots.map((x) => x.key)), d.setWideStamps);
      rememberSet(d);
      recordSnapshot(d);
      setData(d);
      return d;
    } catch (e) {
      setError(`Price refresh failed (${(e as Error).message}). Your previous prices are still shown.`);
    } finally {
      setRefreshing(false);
      setProgress(undefined);
    }
  }, [summary]);

  return { data, loading, progress, error, refreshing, refresh, retry };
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
        const d = memory.get(id) ?? (await getCachedSet(id)) ?? (await getAnyCachedSet(id));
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

/** Re-download one set's prices outside of a binder view (home-screen "Refresh all"). */
export async function refreshSetPrices(summary: SetSummary): Promise<SetData> {
  const d = await fetchSet(summary);
  await refreshAddedCards(d.id);
  migrateSlotKeys(d.id, new Set(d.slots.map((x) => x.key)), d.setWideStamps);
  rememberSet(d);
  recordSnapshot(d);
  return d;
}

const DAY = 24 * 60 * 60 * 1000;
const autoChecked = new Set<string>();

/**
 * Keeps the home screen current without opening each set: started sets whose saved prices are more than a
 * day old (or from an older app version) are re-downloaded quietly in the background, one at a time.
 * Returns a short status line while it's working.
 */
export function useBackgroundPriceUpdates(summaries: SetSummary[]): string | null {
  const [status, setStatus] = useState<string | null>(null);
  const key = summaries.map((s) => s.id).join(',');
  useEffect(() => {
    let alive = true;
    (async () => {
      const todo: SetSummary[] = [];
      for (const s of summaries) {
        if (autoChecked.has(s.id)) continue;
        autoChecked.add(s.id);
        const cached = memory.get(s.id) ?? (await getCachedSet(s.id)) ?? (await getAnyCachedSet(s.id));
        if (!cached || cached.schema !== SET_SCHEMA || Date.now() - cached.pricesFetchedAt > DAY) todo.push(s);
      }
      for (let i = 0; i < todo.length; i++) {
        if (alive) setStatus(`Updating prices: ${todo[i].name}${todo.length > 1 ? ` (${i + 1} of ${todo.length})` : ''}…`);
        try {
          await refreshSetPrices(todo[i]);
        } catch {
          autoChecked.delete(todo[i].id); // try again next time
        }
      }
      if (alive) setStatus(null);
    })();
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return status;
}
