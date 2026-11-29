import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Slot } from '../data/types';
import type { Layout } from '../store/types';
import { ChevronLeft, ChevronRight } from './Icons';

const DIMS: Record<Layout, { cols: number; rows: number }> = {
  '2x2': { cols: 2, rows: 2 },
  '3x3': { cols: 3, rows: 3 },
  '4x3': { cols: 4, rows: 3 },
  '4x4': { cols: 4, rows: 4 },
};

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

function useViewportHeight() {
  const [h, setH] = useState(window.innerHeight);
  useEffect(() => {
    const on = () => setH(window.innerHeight);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return h;
}

interface Props {
  slots: Slot[];
  layout: Layout;
  /** When this changes, jump back to the first page. */
  resetKey: string;
  renderPocket: (slot: Slot) => ReactNode;
}

export function BinderSpread({ slots, layout, resetKey, renderPocket }: Props) {
  const { cols, rows } = DIMS[layout];
  const perPage = cols * rows;
  const narrow = useNarrow();
  const vh = useViewportHeight();
  const pagesPerView = narrow ? 1 : 2;
  const pageCount = Math.max(1, Math.ceil(slots.length / perPage));
  const viewCount = Math.ceil(pageCount / pagesPerView);
  const [view, setView] = useState(0);
  const [dir, setDir] = useState<'l' | 'r' | ''>('');
  // Changing filters starts at page 1; changing layout keeps you near the same card.
  const perView = perPage * pagesPerView;
  const prev = useRef({ perView, view: 0, resetKey });
  let current = view;
  if (prev.current.resetKey !== resetKey) current = 0;
  else if (prev.current.perView !== perView) current = Math.floor((prev.current.view * prev.current.perView) / perView);
  if (current !== view) {
    prev.current = { perView, view: current, resetKey };
    setView(current);
  }
  const clamped = Math.max(0, Math.min(current, viewCount - 1));
  prev.current = { perView, view: clamped, resetKey };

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

  // Swipe to turn pages on touch screens.
  const touch = useRef<{ x: number; y: number } | null>(null);

  const pages = Array.from({ length: pagesPerView }, (_, i) => clamped * pagesPerView + i);

  // Size the binder so a full spread fits on screen without scrolling.
  // Fit one spread (plus the pager) in the window; the toolbar scrolls away above it.
  const pocketH = Math.max(110, (vh - (narrow ? 150 : 170)) / rows - 8);
  const pocketW = (pocketH * 63) / 88;
  const pageW = cols * pocketW + (cols - 1) * 8 + 24;
  const maxWidth = narrow ? undefined : Math.max(560, pagesPerView * pageW + 26 + 36);

  return (
    <div
      className="binder-wrap"
      style={{ maxWidth, margin: '0 auto' }}
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const dx = e.changedTouches[0].clientX - touch.current.x;
        const dy = e.changedTouches[0].clientY - touch.current.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      <div key={`${clamped}-${layout}`} className={`spread ${pagesPerView === 1 ? 'single' : ''} ${dir === 'r' ? 'page-turn-r' : dir === 'l' ? 'page-turn-l' : ''}`}>
        {pages.map((p, i) => {
          const items = slots.slice(p * perPage, p * perPage + perPage);
          const blank = p >= pageCount;
          const page = (
            <div key={p} className={`page ${i === 0 && pagesPerView === 2 ? 'page-left' : 'page-right'} ${blank ? 'blank' : ''}`}>
              <div className="page-grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
                {items.map((s) => (
                  <div key={s.key}>{renderPocket(s)}</div>
                ))}
                {Array.from({ length: perPage - items.length }, (_, k) => (
                  <div key={`e${k}`} className="pocket empty" aria-hidden />
                ))}
              </div>
              <div className="page-num">{blank ? '' : `Page ${p + 1}`}</div>
            </div>
          );
          return i === 1 ? [<div key="spine" className="spine" />, page] : page;
        })}
      </div>
      <div className="pager">
        <button className="btn" onClick={() => go(-1)} disabled={clamped === 0} aria-label="Previous page">
          <ChevronLeft /> Prev
        </button>
        <span>
          {pagesPerView === 2
            ? `Pages ${pages[0] + 1}–${Math.min(pages[1] + 1, pageCount)}`
            : `Page ${pages[0] + 1}`}{' '}
          of {pageCount}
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
              {pagesPerView === 2 ? `Pages ${v * 2 + 1}–${Math.min(v * 2 + 2, pageCount)}` : `Page ${v + 1}`}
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
