import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { PENDING_ART, publicUrl } from '../data/images';
import type { Slot } from '../data/types';
import type { Condition } from '../store/types';
import { money } from '../lib/format';
import { formatCollectorNumber } from '../lib/collectionList';
import { needsOversizeOverlay } from '../lib/jumbo';
import { originFromEvent, type CelebrateOrigin } from '../lib/celebration';
import { shortCopyLabel } from '../store/stats';
import { OversizeBanner } from './OversizeBanner';

export type ListCopyChip = { id: string; name: string; owned: boolean };

export type ListRowMode =
  | { kind: 'single'; owned: boolean; condition?: Condition }
  | { kind: 'all'; have: number; total: number; copies: ListCopyChip[] };

interface RowProps {
  slot: Slot;
  mode: ListRowMode;
  official?: number;
  extras?: number;
  bulkQty?: number;
  highlight?: boolean;
  onClick: (slot: Slot, origin?: CelebrateOrigin | null) => void;
  onInfo: (slot: Slot) => void;
  onToggleCopy?: (slot: Slot, copyId: string, origin?: CelebrateOrigin | null) => void;
}

export const CollectionListRow = memo(function CollectionListRow({
  slot,
  mode,
  official,
  extras = 0,
  bulkQty = 0,
  highlight = false,
  onClick,
  onInfo,
  onToggleCopy,
}: RowProps) {
  const spare = extras + bulkQty;
  const pending = publicUrl(PENDING_ART);
  const [src, setSrc] = useState(() => publicUrl(slot.image));
  const [imgFailed, setImgFailed] = useState(false);
  const rowRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    setSrc(publicUrl(slot.image));
    setImgFailed(false);
  }, [slot.image, slot.key]);

  useEffect(() => {
    if (!highlight || !rowRef.current) return;
    rowRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [highlight]);

  let state: 'owned' | 'partial' | 'missing';
  if (mode.kind === 'single') state = mode.owned ? 'owned' : 'missing';
  else state = mode.have >= mode.total ? 'owned' : mode.have > 0 ? 'partial' : 'missing';

  const numberLabel = formatCollectorNumber(slot.localId, official);
  const showOversize = needsOversizeOverlay(slot);
  const allLabel =
    mode.kind === 'all'
      ? mode.copies.map((c) => `${c.name}: ${c.owned ? 'owned' : 'missing'}`).join('; ')
      : '';
  const title = `${numberLabel} ${slot.name} — ${slot.variantLabel}${slot.price != null ? ` — ${money(slot.price)}` : ''}`;

  return (
    <li
      ref={rowRef}
      className={`collection-list-row ${state}${highlight ? ' jump-hl' : ''}${slot.custom ? ' custom' : ''}`}
      data-slot={slot.key}
    >
      <button
        type="button"
        className="collection-list-main"
        aria-label={`${title}. ${mode.kind === 'single' ? (mode.owned ? 'Owned' : 'Missing') : `${mode.have} of ${mode.total} copies. ${allLabel}`}`}
        title={title}
        onClick={(e) => onClick(slot, originFromEvent(e))}
      >
        <span className={`collection-list-art ${state}`}>
          {src && !imgFailed ? (
            <img
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => {
                if (src !== pending) setSrc(pending);
                else setImgFailed(true);
              }}
              draggable={false}
            />
          ) : (
            <span className="collection-list-art-fallback" aria-hidden>
              #
            </span>
          )}
          {showOversize && <OversizeBanner />}
        </span>
        <span className="collection-list-meta">
          <span className="collection-list-name">{slot.name}</span>
          <span className="collection-list-sub muted small">
            <span className="collection-list-num">{numberLabel}</span>
            <span aria-hidden>·</span>
            <span>{slot.rarity || '—'}</span>
            <span aria-hidden>·</span>
            <span>{slot.variantLabel}</span>
            {spare > 0 && (
              <span
                className="collection-list-extra"
                title={
                  bulkQty > 0 && extras > 0
                    ? `${spare} bulk/extra (${extras} binder · ${bulkQty} bulk)`
                    : bulkQty > 0
                      ? `${bulkQty} in bulk`
                      : `${extras} bulk/extra`
                }
              >
                +{spare}
              </span>
            )}
            {mode.kind === 'single' && mode.owned && mode.condition && mode.condition !== 'NM' && (
              <span className="collection-list-cond">{mode.condition}</span>
            )}
          </span>
        </span>
      </button>

      <div className="collection-list-side">
        {mode.kind === 'all' ? (
          <div className="copy-chips collection-list-chips" role="group" aria-label="Ownership per copy">
            {mode.copies.map((c, i) => (
              <button
                key={c.id}
                type="button"
                className={`copy-chip ${c.owned ? 'on' : ''}`}
                title={`${c.name}: ${c.owned ? 'owned — tap to remove' : 'missing — tap to add'}`}
                aria-pressed={c.owned}
                aria-label={`${c.name}: ${c.owned ? 'owned' : 'missing'}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCopy?.(slot, c.id, originFromEvent(e));
                }}
              >
                {shortCopyLabel(c.name, i)}
              </button>
            ))}
          </div>
        ) : (
          <span className={`collection-list-owned-pill ${mode.owned ? 'on' : ''}`}>
            {mode.owned ? 'Owned' : 'Missing'}
          </span>
        )}
        <span
          className="collection-list-price"
          title={
            slot.price == null ? 'No market price available' : slot.priceSource === 'mine' ? 'Your price' : undefined
          }
        >
          {slot.price != null ? `${slot.priceSource === 'mine' ? '★ ' : ''}${money(slot.price)}` : '—'}
        </span>
        <button
          type="button"
          className="info-btn collection-list-info"
          aria-label={`Details for ${slot.name}`}
          title="Card details"
          onClick={(e) => {
            e.stopPropagation();
            onInfo(slot);
          }}
        >
          i
        </button>
      </div>
    </li>
  );
});

/** Compact scrollable list of the same slots shown in the binder. */
export function CollectionList({
  slots,
  renderRow,
}: {
  slots: Slot[];
  renderRow: (slot: Slot) => ReactNode;
}) {
  return (
    <ul className="collection-list" role="list" aria-label="Card list">
      {slots.map((slot) => renderRow(slot))}
    </ul>
  );
}
