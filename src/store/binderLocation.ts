// Physical binder position for a pocket — matches how BinderSpread lays out pages.
import type { Slot } from '../data/types';
import type { Layout } from './types';

export const LAYOUT_DIMS: Record<Layout, { cols: number; rows: number }> = {
  '2x2': { cols: 2, rows: 2 },
  '3x3': { cols: 3, rows: 3 },
  '4x3': { cols: 4, rows: 3 },
  '4x4': { cols: 4, rows: 4 },
};

export interface BinderLocation {
  /** 1-based page number as shown under the binder page. */
  page: number;
  /** 1-based pocket index on that page (left→right, top→bottom). */
  pocket: number;
  row: number;
  col: number;
  /** Human label matching the binder UI, e.g. "Page 3 · pocket 5 (row 2, col 2)". */
  label: string;
}

/**
 * Pack slots into pages the same way the binder does (including optional page-break keys),
 * then return where `slotKey` sits.
 */
export function binderLocation(
  slots: Slot[],
  slotKey: string,
  layout: Layout,
  breakBefore?: Set<string>,
): BinderLocation | null {
  const { cols, rows } = LAYOUT_DIMS[layout];
  const perPage = cols * rows;
  const pages: Slot[][] = [];
  let cur: Slot[] = [];
  for (const s of slots) {
    if (cur.length === perPage || (cur.length && breakBefore?.has(s.key))) {
      pages.push(cur);
      cur = [];
    }
    cur.push(s);
  }
  if (cur.length || !pages.length) pages.push(cur);

  for (let p = 0; p < pages.length; p++) {
    const i = pages[p].findIndex((s) => s.key === slotKey);
    if (i < 0) continue;
    const pocket = i + 1;
    const row = Math.floor(i / cols) + 1;
    const col = (i % cols) + 1;
    return {
      page: p + 1,
      pocket,
      row,
      col,
      label: `Page ${p + 1} · pocket ${pocket} (row ${row}, col ${col})`,
    };
  }
  return null;
}

/** Fallback when set data isn't loaded yet — still records something useful. */
export function unknownLocation(): BinderLocation {
  return { page: 0, pocket: 0, row: 0, col: 0, label: 'Location unknown (open the set once to refresh)' };
}
