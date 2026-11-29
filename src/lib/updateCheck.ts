// Tells you when a newer version of Card Vault has been published, so you never get stuck on an old copy.
import { useEffect, useState } from 'react';

/** The built app's main script name changes with every release (e.g. assets/index-AbC123.js). */
function scriptId(html: string): string | null {
  const m = html.match(/assets\/index-[\w-]+\.js/);
  return m ? m[0] : null;
}

export function useUpdateAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const current = [...document.scripts].map((s) => s.src).find((src) => /assets\/index-[\w-]+\.js/.test(src));
    const currentId = current ? scriptId(current) : null;
    if (!currentId) return;
    const check = async () => {
      try {
        const res = await fetch(`./index.html?v=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const latest = scriptId(await res.text());
        if (latest && latest !== currentId) setAvailable(true);
      } catch {
        /* offline — try again later */
      }
    };
    check();
    const timer = setInterval(check, 15 * 60 * 1000);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return available;
}
