import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Slot } from '../data/types';
import type { Layout } from '../store/types';
import { ChevronLeft, ChevronRight } from './Icons';

const DIMS: Record<Layout, { cols: number; rows: number }> = {
  '2x2': { cols: 2, rows: 2 },
  '3x3': { cols: 3, rows: 3 },
  '4x3': { cols: 4, rows: 3 },
  '4x4': { cols: 4, rows: 4 },
};

/** Trading-card width / height (≈ 63×88 mm). */
const CARD_AR = 63 / 88;

/** Keep in sync with binder spacing tokens in styles.css. */
const GAP_DESKTOP = 4;
/** Tight gutters on phones so the 63:88 grid can claim more width. */
const GAP_NARROW = 2;
const PAGE_PAD_DESKTOP = 6;
const PAGE_PAD_NARROW = 2;
const WRAP_PAD_DESKTOP = 10;
const WRAP_PAD_NARROW = 2;
const SPINE = 18;
const PAGE_FOOT = 28;
const PAGE_FOOT_NARROW = 22;
const PAGER = 52;
const PAGER_NARROW = 44;
const TOPBAR = 56;
const TOPBAR_NARROW = 52;
/** Small buffer for sticky chrome / safe-area so a full page still fits. */
const FIT_BUFFER = 12;
const FIT_BUFFER_NARROW = 6;
/** Below this height, force one page at a time (phone landscape). */
const SHORT_VH = 520;

function useNarrow() {
  const q = '(max-width: 760px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** Prefer visualViewport (iOS Safari dynamic toolbars) then innerHeight. */
function useViewport() {
  const read = () => {
    const vv = window.visualViewport;
    return {
      w: Math.round(vv?.width ?? window.innerWidth),
      h: Math.round(vv?.height ?? window.innerHeight),
    };
  };
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const on = () => setVp(read());
    window.addEventListener('resize', on);
    window.visualViewport?.addEventListener('resize', on);
    window.visualViewport?.addEventListener('scroll', on);
    return () => {
      window.removeEventListener('resize', on);
      window.visualViewport?.removeEventListener('resize', on);
      window.visualViewport?.removeEventListener('scroll', on);
    };
  }, []);
  return vp;
}

interface Props {
  slots: Slot[];
  layout: Layout;
  /** When this changes, jump back to the first page. */
  resetKey: string;
  renderPocket: (slot: Slot) => ReactNode;
  /** Shown on the inside front cover, opposite page 1. */
  cover?: ReactNode;
  /** Optional control under each page (e.g. "mark the whole page"). */
  pageAction?: (pageSlots: Slot[]) => ReactNode;
  /** Pockets that must start a new page (the rest of the page before them stays empty, like a printed guide). */
  breakBefore?: Set<string>;
  /** Jump to the spread that contains this slot key (search / deep link). */
  focusSlotKey?: string | null;
  /** Called after a focus jump so the parent can clear focusSlotKey and re-trigger later. */
  onFocusApplied?: (slotKey: string) => void;
  /** Slot key to ring-highlight after a search jump. */
  highlightSlotKey?: string | null;
  /** Optional CSS vars / tone class for a per-set binder shell color. */
  shellStyle?: CSSProperties;
  shellClassName?: string;
}

/**
 * Like a real binder: open it and page 1 lies on the right with the inside cover on the left;
 * after that, pages face each other 2–3, 4–5, … On a phone, one page at a time.
 */
export function BinderSpread({
  slots,
  layout,
  resetKey,
  renderPocket,
  cover,
  pageAction,
  breakBefore,
  focusSlotKey,
  onFocusApplied,
  highlightSlotKey,
  shellStyle,
  shellClassName,
}: Props) {
  const { cols, rows } = DIMS[layout];
  const perPage = cols * rows;
  const narrow = useNarrow();
  const { w: vw, h: vh } = useViewport();
  // Phones stay single-page in landscape too (short viewport), even when width > 760.
  const two = !narrow && vh >= SHORT_VH;
  const pageList = useMemo(() => {
    const out: Slot[][] = [];
    let cur: Slot[] = [];
    for (const s of slots) {
      if (cur.length === perPage || (cur.length && breakBefore?.has(s.key))) {
        out.push(cur);
        cur = [];
      }
      cur.push(s);
    }
    if (cur.length || !out.length) out.push(cur);
    return out;
  }, [slots, perPage, breakBefore]);
  const pageCount = pageList.length;
  const viewCount = two ? 1 + Math.ceil((pageCount - 1) / 2) : pageCount;
  const pageToView = (p: number) => (two ? (p === 0 ? 0 : Math.floor((p + 1) / 2)) : p);
  const firstPageOf = (v: number) => (two ? (v === 0 ? 0 : 2 * v - 1) : v);
  /** Pages shown in a view; -1 is the inside cover. */
  const pagesOf = (v: number) => (two ? (v === 0 ? [-1, 0] : [2 * v - 1, 2 * v]) : [v]);

  const [view, setView] = useState(0);
  const [dir, setDir] = useState<'l' | 'r' | ''>('');
  // Changing filters starts at page 1; changing layout keeps you near the same card.
  const prev = useRef({ perPage, two, view: 0, resetKey });
  const lastFocus = useRef<string | null>(null);
  let current = view;
  if (prev.current.resetKey !== resetKey) current = 0;
  else if (prev.current.perPage !== perPage || prev.current.two !== two) {
    const was = prev.current;
    const firstSlot = (was.two ? (was.view === 0 ? 0 : 2 * was.view - 1) : was.view) * was.perPage;
    current = pageToView(Math.floor(firstSlot / perPage));
  }
  // Search / deep-link: jump to the page that holds focusSlotKey.
  if (focusSlotKey && focusSlotKey !== lastFocus.current) {
    const pageIdx = pageList.findIndex((page) => page.some((s) => s.key === focusSlotKey));
    if (pageIdx >= 0) {
      current = pageToView(pageIdx);
      lastFocus.current = focusSlotKey;
      queueMicrotask(() => onFocusApplied?.(focusSlotKey));
    }
  } else if (!focusSlotKey) {
    lastFocus.current = null;
  }
  if (current !== view) {
    prev.current = { perPage, two, view: current, resetKey };
    setView(current);
  }
  const clamped = Math.max(0, Math.min(current, viewCount - 1));
  prev.current = { perPage, two, view: clamped, resetKey };

  const go = (d: number) => {
    const next = Math.max(0, Math.min(viewCount - 1, clamped + d));
    if (next !== clamped) {
      setDir(d > 0 ? 'r' : 'l');
      setView(next);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      if (document.querySelector('.overlay')) return;
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // After a search jump, bring the highlighted pocket into view (esp. on phones).
  useEffect(() => {
    if (!highlightSlotKey) return;
    const t = window.setTimeout(() => {
      document.querySelector('.pocket-hit')?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }, 50);
    return () => window.clearTimeout(t);
  }, [highlightSlotKey, clamped, layout]);

  // Swipe to turn pages on touch screens.
  const touch = useRef<{ x: number; y: number } | null>(null);

  const pages = pagesOf(clamped);
  const showingCover = two && pages[0] === -1;
  const label = (v: number) => {
    const ps = pagesOf(v).filter((p) => p >= 0 && p < pageCount).map((p) => p + 1);
    return ps.length > 1 ? `Pages ${ps[0]}–${ps[1]}` : `Page ${ps[0] ?? firstPageOf(v) + 1}`;
  };

  // Size pockets from viewport width AND height (63:88). When height caps the cards,
  // shrink the binder to the spread content and center it — never leave a blank gutter
  // inside a full-bleed page (regression from packing a short grid against the spine).
  // On phones, use edge-to-edge leather + minimal gutters (see .main.binder-main).
  const phone = narrow || vh < SHORT_VH;
  const gap = phone ? GAP_NARROW : GAP_DESKTOP;
  const pagePad = phone ? PAGE_PAD_NARROW : PAGE_PAD_DESKTOP;
  const wrapPad = phone ? WRAP_PAD_NARROW : WRAP_PAD_DESKTOP;
  // .main horizontal padding — 0 on binder phones (styles.css .main.binder-main)
  const mainPadX = phone ? 0 : 12;
  const availW = Math.max(280, vw - mainPadX * 2 - wrapPad * 2);
  // Topbar includes quick-search on binder routes; keep a little extra room so the spread still fits.
  const topChrome = phone ? TOPBAR_NARROW : TOPBAR + 4;
  const pageFoot = phone ? PAGE_FOOT_NARROW : PAGE_FOOT;
  const pagerH = phone ? PAGER_NARROW : PAGER;
  const fitBuf = phone ? FIT_BUFFER_NARROW : FIT_BUFFER;
  const availH = Math.max(
    200,
    vh - topChrome - wrapPad * 2 - pagePad * 2 - pageFoot - pagerH - fitBuf,
  );
  const pocketWFromH = ((availH - (rows - 1) * gap) / rows) * CARD_AR;

  // Compact inside-cover — visible set info without claiming half the spread.
  // Sized against the eventual card page so the open binder stays balanced.
  const coverBudget = showingCover
    ? Math.round(Math.min(200, Math.max(120, Math.min(availW * 0.22, pocketWFromH * 1.05))))
    : 0;

  let pageInnerCap: number;
  if (!two) {
    pageInnerCap = availW - pagePad * 2;
  } else if (showingCover) {
    pageInnerCap = availW - SPINE - coverBudget - pagePad * 2;
  } else {
    pageInnerCap = (availW - SPINE) / 2 - pagePad * 2;
  }
  const pocketWFromW = (pageInnerCap - (cols - 1) * gap) / cols;
  // Phone floor is lower so short landscape can still honor the height fit.
  const pocketW = Math.max(phone ? 56 : 72, Math.min(pocketWFromW, pocketWFromH));
  const gridW = cols * pocketW + (cols - 1) * gap;
  const pageContentW = gridW + pagePad * 2;
  const coverW = showingCover ? coverBudget : 0;

  // Content-sized binder: page width tracks the fitted grid (no dead gutter, no vertical overflow).
  // On phones when width wins, that equals the viewport → edge-to-edge leather.
  let binderMax: number;
  if (!two) {
    binderMax = pageContentW + wrapPad * 2;
  } else if (showingCover) {
    binderMax = coverW + SPINE + pageContentW + wrapPad * 2;
  } else {
    binderMax = 2 * pageContentW + SPINE + wrapPad * 2;
  }
  const maxBleed = vw - mainPadX * 2;
  binderMax = Math.min(binderMax, maxBleed);
  if (two) binderMax = Math.max(560, binderMax);
  binderMax = Math.min(binderMax, maxBleed);

  const wrapStyle: CSSProperties = {
    width: binderMax,
    maxWidth: '100%',
    margin: '0 auto',
    ['--pocket-gap' as string]: `${gap}px`,
    ['--page-pad' as string]: `${pagePad}px`,
    ['--pocket-w' as string]: `${pocketW}px`,
    ...shellStyle,
  };
  const spreadClass = [
    'spread',
    two ? '' : 'single',
    showingCover ? 'with-cover' : '',
    dir === 'r' ? 'page-turn-r' : dir === 'l' ? 'page-turn-l' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const spreadStyle: CSSProperties | undefined = !two
    ? { gridTemplateColumns: `minmax(0, ${pageContentW}px)` }
    : showingCover
      ? { gridTemplateColumns: `${coverW}px ${SPINE}px minmax(0, ${pageContentW}px)` }
      : { gridTemplateColumns: `minmax(0, ${pageContentW}px) ${SPINE}px minmax(0, ${pageContentW}px)` };
  // Grid fills its page exactly (page width == content); keep search/highlight wrappers intact.
  const gridStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
    width: '100%',
  };
  return (
    <div
      className={['binder-wrap', shellClassName].filter(Boolean).join(' ')}
      style={wrapStyle}
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const dx = e.changedTouches[0].clientX - touch.current.x;
        const dy = e.changedTouches[0].clientY - touch.current.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      <div key={`${clamped}-${layout}`} className={spreadClass} style={spreadStyle}>
        {pages.map((p, i) => {
          const side = two && i === 0 ? 'page-left' : 'page-right';
          let page: ReactNode;
          if (p === -1) {
            page = (
              <div key="cover" className={`page inside-cover ${side}`} aria-label="Inside cover">
                {cover}
              </div>
            );
          } else {
            const items = pageList[p] ?? [];
            const blank = p >= pageCount;
            page = (
              <div key={p} className={`page ${side} ${blank ? 'blank' : ''}`}>
                <div className="page-grid" style={gridStyle}>
                  {items.map((s) => (
                    <div
                      key={s.key}
                      className={s.key === highlightSlotKey ? 'pocket-hit' : undefined}
                      data-search-hit={s.key === highlightSlotKey ? '1' : undefined}
                    >
                      {renderPocket(s)}
                    </div>
                  ))}
                  {Array.from({ length: perPage - items.length }, (_, k) => (
                    <div key={`e${k}`} className="pocket empty" aria-hidden />
                  ))}
                </div>
                <div className="page-foot">
                  <span className="page-num">{blank ? 'Empty page' : `Page ${p + 1}`}</span>
                  {!blank && items.length > 0 && pageAction?.(items)}
                </div>
              </div>
            );
          }
          return two && i === 1 ? [<div key="spine" className="spine" />, page] : page;
        })}
      </div>
      <div className="pager">
        <button className="btn" onClick={() => go(-1)} disabled={clamped === 0} aria-label="Previous page">
          <ChevronLeft /> Prev
        </button>
        <span>
          {label(clamped)} of {pageCount}
        </span>
        <select
          className="select"
          aria-label="Jump to page"
          value={clamped}
          onChange={(e) => {
            setDir('');
            setView(Number(e.target.value));
          }}
        >
          {Array.from({ length: viewCount }, (_, v) => (
            <option key={v} value={v}>
              {label(v)}
            </option>
          ))}
        </select>
        <button className="btn" onClick={() => go(1)} disabled={clamped >= viewCount - 1} aria-label="Next page">
          Next <ChevronRight />
        </button>
      </div>
    </div>
  );
}
