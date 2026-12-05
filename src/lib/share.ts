/** App origin + path, no hash — works on any host (GitHub Pages, localhost, …). */
export function appUrl(): string {
  return `${location.origin}${location.pathname}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function canNativeShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** Prefer the Web Share API; fall back to copying the URL. */
export async function shareOrCopy(opts: {
  title: string;
  text?: string;
  url: string;
}): Promise<'shared' | 'copied' | 'failed'> {
  if (canNativeShare()) {
    try {
      await navigator.share({ title: opts.title, text: opts.text, url: opts.url });
      return 'shared';
    } catch (e) {
      // User dismissed the sheet — not a failure worth reporting.
      if ((e as Error).name === 'AbortError') return 'failed';
    }
  }
  return (await copyText(opts.url)) ? 'copied' : 'failed';
}
