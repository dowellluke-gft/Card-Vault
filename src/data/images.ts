// Last-resort card art. `image-fallbacks.json` is produced by scripts/audit-missing-art.mjs:
// a remote scan when TCGdex or pokemontcg.io has one, otherwise a local frame in public/art-pending/.
import raw from './image-fallbacks.json';

export const PENDING_ART = 'art-pending/pending.webp';
export const SEALED_PENDING_ART = 'art-pending/sealed-pending.webp';

export interface ArtFallback {
  image: string;
  high?: string;
  source: string;
  /** Replace the catalog URL — it was probed and did not resolve. */
  replaces?: boolean;
}

interface ArtFile {
  version: number;
  cards: Record<string, ArtFallback>;
  sealed: Record<string, ArtFallback>;
}

const art = raw as ArtFile;
export const CARD_ART: Record<string, ArtFallback> = art.cards ?? {};
export const SEALED_ART: Record<string, ArtFallback> = art.sealed ?? {};

function siteBase(base?: string) {
  if (base !== undefined) return base;
  const b = import.meta.env?.BASE_URL;
  return typeof b === 'string' && b ? b : './';
}

/** Absolute CDN URL, or a site-relative path under the GitHub Pages / dev base. */
export function publicUrl(path: string | undefined, base?: string): string {
  const rawPath = path || PENDING_ART;
  if (/^(https?:|data:|blob:)/i.test(rawPath)) return rawPath;
  const b = siteBase(base);
  const rel = rawPath.replace(/^\.\//, '').replace(/^\//, '');
  if (!b || b === '/') return rel;
  return `${b.endsWith('/') ? b : `${b}/`}${rel}`;
}

/**
 * Picture to store on a slot. Fill-only by default: a working catalog / live-filled URL wins.
 * `replaces` is only for URLs the art audit probed as a hard miss (404), never for blank→guess.
 * Otherwise the audited fallback, otherwise the local pending frame. Never empty.
 */
export function pickArt(
  slot: { cardId: string; image?: string },
  map: Record<string, ArtFallback>,
  pending = PENDING_ART,
): string {
  const fb = map[slot.cardId];
  if (slot.image && !fb?.replaces) return slot.image;
  if (fb?.image && (!slot.image || fb.replaces)) return fb.image;
  if (slot.image) return slot.image;
  return pending;
}

export function resolveCardImage(slot: { cardId: string; image?: string }, base?: string): string {
  return publicUrl(pickArt(slot, CARD_ART), base);
}

export function resolveSealedImage(product: { id: number; image?: string }, base?: string): string {
  return publicUrl(pickArt({ cardId: String(product.id), image: product.image }, SEALED_ART, SEALED_PENDING_ART), base);
}

/** Larger sibling for the detail view. Local frames are already full size. */
export function hiResUrl(url: string, high?: string): string {
  if (high) return high;
  if (url.includes('/art-pending/')) return url;
  let out = url.replace('/low.webp', '/high.webp').replace(/\/small$/, '/large').replace(/_200w\.jpg$/, '_in_1000x1000.jpg');
  if (out.includes('images.pokemontcg.io/') && out.endsWith('.png') && !out.endsWith('_hires.png')) {
    out = out.replace(/\.png$/, '_hires.png');
  }
  return out;
}

export function hiResFor(slot: { cardId: string; image?: string }, shown: string): string {
  const fb = CARD_ART[slot.cardId];
  if (fb?.high && (!slot.image || fb.replaces || slot.image === fb.image)) return publicUrl(fb.high);
  return hiResUrl(shown);
}

/** Fills `image` on slots the catalog left blank or pointed at a broken URL. Mutates and returns the list. */
export function applyCardArt<T extends { cardId: string; image?: string; custom?: boolean }>(slots: T[], opts?: { pending?: boolean }): T[] {
  const pending = opts?.pending !== false;
  for (const s of slots) {
    const fb = CARD_ART[s.cardId];
    if (fb?.image && (!s.image || fb.replaces)) s.image = fb.image;
    else if (!s.image && pending && !s.custom) s.image = PENDING_ART;
  }
  return slots;
}
