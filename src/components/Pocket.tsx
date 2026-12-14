import { memo, useEffect, useState } from 'react';
import { PENDING_ART, publicUrl } from '../data/images';
import type { Slot } from '../data/types';
import type { Condition } from '../store/types';
import { money } from '../lib/format';
import { originFromEvent, type CelebrateOrigin } from '../lib/celebration';
import { isJumboSlot, needsOversizeOverlay } from '../lib/jumbo';
import { shortCopyLabel } from '../store/stats';
import { OversizeBanner } from './OversizeBanner';

export type PocketCopyChip = { id: string; name: string; owned: boolean };

export type PocketMode =
  | { kind: 'single'; owned: boolean; condition?: Condition }
  | { kind: 'all'; have: number; total: number; copies: PocketCopyChip[] };

interface Props {
  slot: Slot;
  mode: PocketMode;
  /** Binder extras count for this slot. */
  extras?: number;
  /** Scanned bulk qty for this slot (same set). Combined with extras for the spare badge. */
  bulkQty?: number;
  onClick: (slot: Slot, origin?: CelebrateOrigin | null) => void;
  onInfo: (slot: Slot) => void;
  /** All-copies view: toggle ownership for one labeled copy without opening the panel. */
  onToggleCopy?: (slot: Slot, copyId: string, origin?: CelebrateOrigin | null) => void;
}

export const Pocket = memo(function Pocket({ slot, mode, extras = 0, bulkQty = 0, onClick, onInfo, onToggleCopy }: Props) {
  const spare = extras + bulkQty;
  const pending = publicUrl(PENDING_ART);
  const [src, setSrc] = useState(() => publicUrl(slot.image));
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setSrc(publicUrl(slot.image));
    setImgFailed(false);
  }, [slot.image, slot.key]);
  let state: 'owned' | 'partial' | 'missing';
  if (mode.kind === 'single') state = mode.owned ? 'owned' : 'missing';
  else state = mode.have >= mode.total ? 'owned' : mode.have > 0 ? 'partial' : 'missing';
  const hasArt = Boolean(src && !imgFailed);
  // Missing-with-art: show the card image itself (not the text overlay that used to sit on ultra-faded art).
  const showPlaceholder = state === 'partial' || !hasArt;
  const jumbo = isJumboSlot(slot);
  const showOversize = needsOversizeOverlay(slot);
  const title = `#${slot.localId} ${slot.name}${slot.subset ? ` (${slot.subset})` : ''} — ${slot.variantLabel}${jumbo ? ' — Oversized' : ''}${slot.price != null ? ` — ${money(slot.price)}` : ''}`;
  const allLabel =
    mode.kind === 'all'
      ? mode.copies.map((c) => `${c.name}: ${c.owned ? 'owned' : 'missing'}`).join('; ')
      : '';

  return (
    <div
      className={`pocket ${state}${slot.custom ? ' custom' : ''}${!src || imgFailed ? ' noimg' : ''}${mode.kind === 'all' ? ' multi' : ''}${jumbo ? ' jumbo' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={`${title}. ${mode.kind === 'single' ? (mode.owned ? 'Owned' : 'Missing') : `${mode.have} of ${mode.total} copies. ${allLabel}`}`}
      title={title}
      data-slot={slot.key}
      onClick={(e) => onClick(slot, originFromEvent(e))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(slot, originFromEvent(e));
        }
      }}
    >
      <div className="art">
        {src && !imgFailed && (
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
        )}
      </div>
      {/* Same foil sheen on missing as on partial/owned so art treatment matches. */}
      {isFoil(slot.variantKey) && <div className="foil" aria-hidden />}
      {showPlaceholder && (
        <div className="placeholder" style={state === 'partial' ? { color: '#2b3346' } : undefined}>
          {state !== 'partial' && (
            <>
              <span className="num">#{slot.localId}</span>
              <span className="nm">{slot.name}</span>
              <span className="vr">{slot.variantLabel}</span>
              {slot.subset && <span className="vr">{slot.subset}</span>}
            </>
          )}
        </div>
      )}
      {/* Above art/placeholder, below info/price/number chips — only when art lacks the baked-in watermark. */}
      {showOversize && (
        <div className="oversize-banner-layer">
          <OversizeBanner />
        </div>
      )}
      <div className="top-tags">
        <span className="marks">
          {mode.kind === 'single' && mode.owned && (!src || imgFailed) && <span className="mark ok" title="You have this card">✓</span>}
          {spare > 0 && (
            <span
              className="mark spare"
              title={
                bulkQty > 0 && extras > 0
                  ? `${spare} bulk/extra (${extras} binder extra · ${bulkQty} bulk)`
                  : bulkQty > 0
                    ? `${bulkQty} in bulk`
                    : `${extras} bulk/extra (spare) ${extras === 1 ? 'copy' : 'copies'}`
              }
            >
              +{spare}
            </span>
          )}
        </span>
        {mode.kind === 'single' && mode.owned && mode.condition && mode.condition !== 'NM' && (
          <span className="cond" title="Condition (cards are Near Mint unless marked)">{mode.condition}</span>
        )}
        <span className="corner-cluster">
          <button
            className="info-btn"
            aria-label={`Details for ${slot.name}`}
            title="Card details"
            onClick={(e) => {
              e.stopPropagation();
              onInfo(slot);
            }}
          >
            i
          </button>
          <span className="tag price" title={slot.price == null ? 'No market price available' : slot.priceSource === 'mine' ? 'Your price' : undefined}>
            {slot.price != null ? `${slot.priceSource === 'mine' ? '★ ' : ''}${money(slot.price)}` : '—'}
          </span>
        </span>
      </div>
      <div className="tag-row">
        <span className="tag num" title={`Card number ${slot.localId}`}>{cardNumberBadge(slot.localId)}</span>
        {mode.kind === 'all' ? (
          <div className="copy-chips" role="group" aria-label="Ownership per copy">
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
          <span className="tag variant" title={slot.variantLabel}>{shortVariant(slot.variantLabel)}</span>
        )}
      </div>
    </div>
  );
});

/** Holo, reverse holo and special foils get a subtle shine so they're distinguishable from the plain printing. */
function isFoil(variantKey: string) {
  const [type, ...rest] = variantKey.split('.');
  return type !== 'normal' || rest.some((r) => r === 'cosmos' || r === 'pokeball' || r === 'masterball');
}

/** Collector number already stored on the slot (`011`, `SV001`, `1/132`, …). */
function cardNumberBadge(localId: string) {
  const id = localId.trim();
  if (!id) return '#—';
  if (id.startsWith('#')) return id;
  if (id.includes('/')) return id;
  return `#${id}`;
}

function shortVariant(label: string) {
  return label
    .replace('Reverse Holo', 'Rev Holo')
    .replace('1st Edition', '1st Ed')
    .replace(' · ', ' ')
    .replace(' Stamp', '');
}
