// Tells you when a newer version of Card Vault has been published, so you never get stuck on an old copy.
import { useEffect, useState } from 'react';

/** The built app's main script name changes with every release (e.g. assets/index-AbC123.js). */
function scriptId(html: string): string | null {
  const m = html.match(/assets\/index-[\w-]+\.js/);
  return m ? m[0] : null;
}

/**
 * True when either:
 * - index.html points at a different hashed bundle than this tab loaded, or
 * - a new service worker took control (common on iPhone home-screen PWAs).
 */
export function useUpdateAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const mark = () => setAvailable(true);

    const current = [...document.scripts].map((s) => s.src).find((src) => /assets\/index-[\w-]+\.js/.test(src));
    const currentId = current ? scriptId(current) : null;

    const checkHtml = async () => {
      if (!currentId) return;
      try {
        const res = await fetch(`./index.html?v=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const latest = scriptId(await res.text());
        if (latest && latest !== currentId) mark();
      } catch {
        /* offline — try again later */
      }
    };

    checkHtml();
    const timer = setInterval(checkHtml, 5 * 60 * 1000);
    const onVisible = () => document.visibilityState === 'visible' && void checkHtml();
    document.addEventListener('visibilitychange', onVisible);

    // Service worker took over — this tab is still running the previous JS bundle.
    const onControllerChange = () => mark();
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange);

    const onMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'CV_SW_ACTIVATED') mark();
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);

    // A waiting worker means a deploy landed while this tab stayed open.
    void navigator.serviceWorker?.getRegistration().then((reg) => {
      if (!reg) return;
      if (reg.waiting) mark();
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) mark();
        });
      });
    });

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  }, []);
  return available;
}

/** Activate a waiting service worker (if any), then hard-reload past cached shells. */
export async function applyPendingUpdate(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    reg?.waiting?.postMessage({ type: 'CV_SKIP_WAITING' });
  } catch {
    /* ignore */
  }
  location.replace(`${location.pathname}?v=${Date.now()}${location.hash}`);
}
