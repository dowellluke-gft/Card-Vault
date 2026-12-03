import { memo, useState } from 'react';
import type { Slot } from '../data/types';
import type { Condition } from '../store/types';
import { money } from '../lib/format';

export type PocketMode =
  | { kind: 'single'; owned: boolean; condition?: Condition }
  | { kind: 'all'; have: number; total: number };

interface Props {
  slot: Slot;
  mode: PocketMode;
  extras?: number;
  onClick: (slot: Slot) => void;
  onInfo: (slot: Slot) => void;
}

export const Pocket = memo(function Pocket({ slot, mode, extras = 0, onClick, onInfo }: Props) {
  const [imgFailed, setImgFailed] = useState(false);
  let state: 'owned' | 'partial' | 'missing';
  if (mode.kind === 'single') state = mode.owned ? 'owned' : 'missing';
  else state = mode.have >= mode.total ? 'owned' : mode.have > 0 ? 'partial' : 'missing';
  const need = mode.kind === 'all' ? mode.total - mode.have : 0;
  const showPlaceholder = state !== 'owned' || imgFailed || !slot.image;
  const title = `#${slot.localId} ${slot.name}${slot.subset ? ` (${slot.subset})` : ''} — ${slot.variantLabel}${slot.price != null ? ` — ${money(slot.price)}` : ''}`;

  return (
    <div
      className={`pocket ${state}${slot.custom ? ' custom' : ''}${!slot.image || imgFailed ? ' noimg' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={`${title}. ${mode.kind === 'single' ? (mode.owned ? 'Owned' : 'Missing') : `${mode.have} of ${mode.total} copies`}`}
      title={title}
      data-slot={slot.key}
      onClick={() => onClick(slot)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(slot);
        }
      }}
    >
      <div className="art">
        {slot.image && !imgFailed && (
          <img src={slot.image} alt="" loading="lazy" decoding="async" onError={() => setImgFailed(true)} draggable={false} />
        )}
      </div>
      {state !== 'missing' && isFoil(slot.variantKey) && <div className="foil" aria-hidden />}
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
      <div className="top-tags">
        <span className="marks">
          {mode.kind === 'all' &&
            (need === 0 ? (
              <span className="mark ok" title={`All ${mode.total} copies have it`}>✓</span>
            ) : (
              <span className="mark need" title={`${mode.have} of ${mode.total} copies have it — ${need} still needed`}>{need}</span>
            ))}
          {mode.kind === 'single' && mode.owned && (!slot.image || imgFailed) && <span className="mark ok" title="You have this card">✓</span>}
          {extras > 0 && (
            <span className="mark spare" title={`${extras} extra (spare) ${extras === 1 ? 'copy' : 'copies'}`}>+{extras}</span>
          )}
        </span>
        {mode.kind === 'single' && mode.owned && mode.condition && mode.condition !== 'NM' && (
          <span className="cond" title="Condition (cards are Near Mint unless marked)">{mode.condition}</span>
        )}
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
      </div>
      <div className="tag-row">
        {mode.kind === 'all' ? <span /> : <span className="tag" title={slot.variantLabel}>{shortVariant(slot.variantLabel)}</span>}
        <span className="tag price" title={slot.price == null ? 'No market price available' : slot.priceSource === 'mine' ? 'Your price' : undefined}>
          {slot.price != null ? `${slot.priceSource === 'mine' ? '★ ' : ''}${money(slot.price)}` : '—'}
        </span>
      </div>
    </div>
  );
});

/** Holo, reverse holo and special foils get a subtle shine so they're distinguishable from the plain printing. */
function isFoil(variantKey: string) {
  const [type, ...rest] = variantKey.split('.');
  return type !== 'normal' || rest.some((r) => r === 'cosmos' || r === 'pokeball' || r === 'masterball');
}

function shortVariant(label: string) {
  return label
    .replace('Reverse Holo', 'Rev Holo')
    .replace('1st Edition', '1st Ed')
    .replace(' · ', ' ')
    .replace(' Stamp', '');
}
