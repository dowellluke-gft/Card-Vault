// Small network helpers: JSON fetch with timeout + retry, and a concurrency-limited map.

export class HttpError extends Error {
  constructor(public status: number, url: string) {
    super(`Request failed (${status}) for ${url}`);
  }
}

export async function fetchJson<T>(
  url: string,
  opts: { retries?: number; timeoutMs?: number; init?: RequestInit } = {},
): Promise<T> {
  // The card API has brief "temporarily unavailable" blips, so back off for up to ~20 seconds in total.
  const { retries = 5, timeoutMs = 20000, init } = opts;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      if (res.status === 404) throw new HttpError(404, url); // not worth retrying
      if (!res.ok) throw new HttpError(res.status, url);
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      if (err instanceof HttpError && err.status === 404) throw err;
      if (attempt < retries) await sleep(Math.min(8000, 600 * 2 ** attempt) + Math.random() * 400);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Map over items with at most `limit` running at once. Preserves order. */
export async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  onProgress?: (done: number, total: number) => void,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
      done++;
      onProgress?.(done, items.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
