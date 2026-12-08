import { useEffect, useState } from 'react';
import type { Catalog } from '../../data/types';
import type { Slot } from '../../data/types';
import { celebrateOwned } from '../../lib/celebration';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { loadCardVariants, lookupRanked } from '../../lib/scan/lookup';
import { canAutoAdd, preferredVariant, type MatchConfidence, type RankedMatch } from '../../lib/scan/match';
import { isPlausibleCardName, isPlausibleCollectorField, parsedFromFields, type ParsedCardText } from '../../lib/scan/parseOcr';
import { binderPhotoId, removeCardPhoto, saveCardPhoto } from '../../lib/scan/photos';
import { scanDestination } from '../../lib/scan/destination';
import type { Quad } from '../../lib/scan/geometry';
import { showToast } from '../../lib/toast';
import { binderLocation } from '../../store/binderLocation';
import { binderSlots, pageBreakKeys } from '../../store/binderSlots';
import {
  addToBulk,
  getState,
  purchaseFirstAvailable,
  setCondition,
  setCollectionOf,
  undoPurchase,
  useCollection,
} from '../../store/collection';
import { CONDITIONS, type CollectionState, type Condition } from '../../store/types';
import { getRemembered } from '../../lib/useSetData';
import { CornerAdjust } from './CornerAdjust';

export function ScanConfirm({
  previewUrl,
  rawUrl,
  stored,
  initial,
  catalog,
  quad,
  useOriginal,
  onUseOriginal,
  onApplyQuad,
  onDone,
  onSkip,
}: {
  previewUrl: string;
  rawUrl: string;
  stored: Blob;
  initial: ParsedCardText;
  catalog: Catalog | null | undefined;
  quad: Quad;
  useOriginal: boolean;
  onUseOriginal: (on: boolean) => void;
  onApplyQuad: (quad: Quad) => void;
  onDone: (summary: string) => void;
  onSkip: () => void;
}) {
  const collection = useCollection();
  const [number, setNumber] = useState(initialNumber(initial));
  const [total, setTotal] = useState(initial.total != null ? String(initial.total) : '');
  const [name, setName] = useState(cleanInitialName(initial.name));
  const [note, setNote] = useState('');
  const [condition, setConditionChoice] = useState<Condition>('NM');
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [draftQuad, setDraftQuad] = useState<Quad>(quad);
  const editKey = `${number}|${total}|${name}`;
  const debouncedKey = useDebouncedValue(editKey, 350);
  const [matches, setMatches] = useState<RankedMatch[]>([]);
  const [confidence, setConfidence] = useState<MatchConfidence>('low');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [variants, setVariants] = useState<Slot[]>([]);
  const [variantKey, setVariantKey] = useState('');
  const [variantsLoading, setVariantsLoading] = useState(false);
  const [variantError, setVariantError] = useState<string | null>(null);
  const [variantTry, setVariantTry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [artCanvas, setArtCanvas] = useState<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setNumber(initialNumber(initial));
    setTotal(initial.total != null ? String(initial.total) : '');
    setName(cleanInitialName(initial.name));
  }, [initial]);

  useEffect(() => setDraftQuad(quad), [quad]);

  // Build a small canvas of the flattened photo for perceptual art ranking.
  useEffect(() => {
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(256, img.naturalWidth || 256);
      canvas.height = Math.min(356, img.naturalHeight || 356);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setArtCanvas(null);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      setArtCanvas(canvas);
    };
    img.onerror = () => {
      if (alive) setArtCanvas(null);
    };
    img.src = previewUrl;
    return () => {
      alive = false;
    };
  }, [previewUrl]);

  useEffect(() => {
    const parsed = parsedFromFields(numberFromKey(debouncedKey), totalFromKey(debouncedKey), nameFromKey(debouncedKey));
    if (!catalog) return;
    let alive = true;
    setSearching(true);
    setSearchError(null);
    void lookupRanked(catalog.sets, parsed, new Set(Object.keys(collection.sets)), artCanvas)
      .then((ranked) => {
        if (!alive) return;
        setMatches(ranked.matches);
        setConfidence(ranked.confidence);
        setSelectedId((current) => (ranked.matches.some((m) => m.card.cardId === current) ? current : (ranked.matches[0]?.card.cardId ?? null)));
      })
      .catch(() => {
        if (alive) setSearchError('Couldn’t reach the card catalog. Check your connection and try again.');
      })
      .finally(() => {
        if (alive) setSearching(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedKey, catalog, artCanvas]);

  const selected = matches.find((m) => m.card.cardId === selectedId) ?? matches[0] ?? null;

  useEffect(() => {
    if (!selected || !catalog) {
      setVariants([]);
      setVariantKey('');
      return;
    }
    let alive = true;
    setVariantsLoading(true);
    setVariantError(null);
    const promo = catalog.sets.find((s) => s.id === selected.card.setId)?.isPromoSet ?? false;
    loadCardVariants(selected.card.cardId, promo)
      .then((slots) => {
        if (!alive) return;
        setVariants(slots);
        setVariantKey(preferredVariant(slots)?.key ?? '');
      })
      .catch(() => {
        if (alive) setVariantError('Couldn’t load the printings for this card.');
      })
      .finally(() => {
        if (alive) setVariantsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selected, catalog, variantTry]);

  const slot = variants.find((s) => s.key === variantKey) ?? null;
  const dest = selected && slot ? scanDestination(collection.sets, selected.card.setId, slot.key) : null;
  const artwork = slot?.image || selected?.card.image || matches[0]?.card.image;

  const save = async (forceBulk: boolean) => {
    if (!selected || !slot || saving) return;
    if (canAutoAdd(confidence)) return;
    setSaving(true);
    try {
      const goBulk = forceBulk || !dest || dest.kind === 'bulk';
      if (!goBulk && dest?.kind === 'binder') {
        const added = await addToBinder(selected, slot, stored, note, condition);
        if (added === 'added') {
          onDone(`Added #${slot.localId} ${slot.name} to ${dest.copy.name}`);
          return;
        }
        const entry = addSpare(selected, slot, note);
        if (!entry) return;
        await rememberPhoto('bulk', entry.id, stored);
        onDone(`Every copy already has this printing, so #${slot.localId} ${slot.name} went to bulk`);
        return;
      }
      const entry = addSpare(selected, slot, note);
      if (!entry) return;
      await rememberPhoto('bulk', entry.id, stored);
      showToast({ message: `Added to bulk · #${slot.localId} ${slot.name}` });
      onDone(`Added #${slot.localId} ${slot.name} to bulk`);
    } finally {
      setSaving(false);
    }
  };

  const pickCard = (match: RankedMatch) => {
    setSelectedId(match.card.cardId);
    if (!name.trim() || !isPlausibleCardName(name)) setName(match.card.name);
    if (!number.trim() && match.card.localId) {
      const digits = match.card.localId.replace(/^[A-Za-z]+/, '').replace(/^0+/, '') || match.card.localId;
      setNumber(digits);
    }
    if (!total.trim() && match.card.official) setTotal(String(match.card.official));
  };

  return (
    <div className="scan-confirm">
      <p className={`scan-confidence pill ${confidence === 'high' ? 'good' : confidence === 'medium' ? 'accent' : 'bad'}`}>
        {confidence === 'high'
          ? 'This looks right. Confirm the printing before it is added.'
          : confidence === 'medium'
            ? 'Check the set and the printing. Nothing is added until you confirm.'
            : 'Low confidence — type the name or pick a card below. Nothing is added automatically.'}
      </p>

      <div className="scan-compare">
        <figure>
          <img src={previewUrl} alt="Your flattened card photo" />
          <figcaption>Your photo</figcaption>
        </figure>
        <figure>
          {artwork ? <img src={artwork} alt={`${selected?.card.name ?? 'Card'} artwork`} /> : <div className="scan-ph">No artwork yet</div>}
          <figcaption>Selected match</figcaption>
        </figure>
      </div>

      {matches.length > 0 && (
        <div className="scan-visual-picks" role="listbox" aria-label="Visual card matches">
          {matches.slice(0, 5).map((match) => (
            <button
              key={`vis-${match.card.cardId}`}
              type="button"
              role="option"
              aria-selected={match.card.cardId === selected?.card.cardId}
              className={`scan-visual-pick${match.card.cardId === selected?.card.cardId ? ' on' : ''}`}
              onClick={() => pickCard(match)}
              title={`${match.card.name} · ${match.card.setName}`}
            >
              {match.card.image ? <img src={match.card.image} alt="" /> : <span className="scan-ph sm" />}
              <span className="scan-visual-label">
                #{match.card.localId}
                {match.artScore != null && match.artScore >= 0.4 ? ` · art ${Math.round(match.artScore * 100)}%` : ''}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="scan-crop-tools">
        <label className="check-row" style={{ marginBottom: 0 }}>
          <input type="checkbox" checked={useOriginal} onChange={(e) => onUseOriginal(e.target.checked)} />
          <span>Use original (skip auto-crop)</span>
        </label>
        <button type="button" className="btn small" onClick={() => setAdjustOpen((v) => !v)}>
          {adjustOpen ? 'Hide corners' : 'Adjust corners'}
        </button>
      </div>
      {adjustOpen && !useOriginal && (
        <div className="scan-adjust">
          <CornerAdjust rawUrl={rawUrl} quad={draftQuad} onChange={setDraftQuad} />
          <button type="button" className="btn small primary" onClick={() => onApplyQuad(draftQuad)}>
            Apply crop
          </button>
        </div>
      )}

      <div className="scan-fields">
        <label>
          Number
          <input className="input" value={number} onChange={(e) => setNumber(e.target.value)} inputMode="text" aria-label="Card number" />
        </label>
        <label>
          Set total
          <input className="input" value={total} onChange={(e) => setTotal(e.target.value)} inputMode="numeric" aria-label="Set total" />
        </label>
        <label className="scan-name">
          Name
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Card name"
            placeholder="Type to search, e.g. pika"
            autoComplete="off"
          />
        </label>
      </div>
      <p className="muted small">
        {name.trim().length >= 2 && !total.trim()
          ? 'Showing cards by name across sets. Pick one, then the printing.'
          : 'Printed like 011/086. Fix anything the reader missed, or type the name to search.'}
      </p>
      {!catalog && <p className="muted small">Loading the card catalog…</p>}
      {searching && <p className="muted small">Looking up matches…</p>}
      {searchError && <div className="error-box">{searchError}</div>}

      <div className="scan-matches" role="listbox" aria-label="Possible cards">
        {matches.length === 0 && !searching && catalog && (
          <p className="muted small">No catalog card matched yet. Type a few letters of the name.</p>
        )}
        {matches.map((match) => (
          <button
            key={match.card.cardId}
            type="button"
            role="option"
            aria-selected={match.card.cardId === selected?.card.cardId}
            className={`scan-match${match.card.cardId === selected?.card.cardId ? ' on' : ''}`}
            onClick={() => pickCard(match)}
          >
            {match.card.image ? <img src={match.card.image} alt="" /> : <span className="scan-ph sm" />}
            <span>
              <b>
                #{match.card.localId} {match.card.name}
              </b>
              <span className="muted small">
                {match.card.setName}
                {match.artScore != null && match.artScore >= 0.45 ? ` · art ${Math.round(match.artScore * 100)}%` : ''}
                {match.nameScore < 0.45 ? ' · name was hard to read' : ''}
              </span>
            </span>
          </button>
        ))}
      </div>

      {variantsLoading && <p className="muted small">Loading printings…</p>}
      {variantError && (
        <div className="error-box row">
          <span style={{ flex: 1 }}>{variantError}</span>
          <button type="button" className="btn small" onClick={() => setVariantTry((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      {variants.length > 0 && (
        <div className="seg scan-variants" role="group" aria-label="Printing">
          {variants.map((v) => (
            <button key={v.key} type="button" className={v.key === variantKey ? 'on' : ''} onClick={() => setVariantKey(v.key)}>
              {v.variantLabel}
            </button>
          ))}
        </div>
      )}

      {dest?.kind === 'binder' && (
        <p className="muted small">
          Missing from <b>{dest.copy.name}</b>. Adding it marks that copy owned, same as Purchased.
        </p>
      )}
      {dest?.kind === 'bulk' && dest.reason === 'no-binder' && (
        <p className="muted small">This set isn’t in your binder yet, so the card goes to Bulk unless you start that set first.</p>
      )}
      {dest?.kind === 'bulk' && dest.reason === 'all-owned' && (
        <p className="muted small">Every binder copy already has this printing, so it goes to Bulk.</p>
      )}

      <div className="scan-fields">
        <label>
          Condition
          <select className="select" value={condition} onChange={(e) => setConditionChoice(e.target.value as Condition)} aria-label="Condition">
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="scan-name">
          Note
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional, kept on bulk" aria-label="Condition note" maxLength={120} />
        </label>
      </div>

      <div className="scan-actions">
        {dest?.kind === 'binder' && (
          <button type="button" className="btn primary" disabled={!slot || saving} onClick={() => void save(false)}>
            {saving ? 'Adding…' : `Add to ${dest.copy.name}`}
          </button>
        )}
        <button type="button" className="btn" disabled={!slot || saving} onClick={() => void save(true)}>
          {dest?.kind === 'binder' ? 'Add to bulk instead' : 'Add to bulk'}
        </button>
        <button type="button" className="btn ghost" onClick={onSkip} disabled={saving}>
          Skip
        </button>
      </div>
    </div>
  );
}

function cleanInitialName(name: string | null | undefined) {
  if (!name) return '';
  if (!isPlausibleCardName(name)) return '';
  // Don't prefill tiny OCR crumbs ("cic"); the user can still type a short real name.
  if ((name.match(/[A-Za-zÀ-ÿ]/g)?.length ?? 0) < 4) return '';
  return name;
}

function initialNumber(parsed: ParsedCardText) {
  if (parsed.number == null) return '';
  const digits = String(parsed.number);
  const value = parsed.prefix ? `${parsed.prefix}${digits}` : digits;
  // Soft OCR numbers: never prefill junk like REAT11 into the Number field.
  return isPlausibleCollectorField(value) ? value : '';
}

function numberFromKey(key: string) {
  return key.split('|')[0] ?? '';
}
function totalFromKey(key: string) {
  return key.split('|')[1] ?? '';
}
function nameFromKey(key: string) {
  return key.split('|').slice(2).join('|');
}

async function addToBinder(match: RankedMatch, slot: Slot, stored: Blob, note: string, condition: Condition): Promise<'added' | 'full'> {
  const state = getState();
  const place = locationFor(state, match.card.setId, slot.key);
  const result = purchaseFirstAvailable({
    setId: match.card.setId,
    setName: match.card.setName,
    slotKey: slot.key,
    cardName: slot.name,
    localId: slot.localId,
    variantLabel: slot.variantLabel,
    rarity: slot.rarity,
    price: slot.price,
    note: note.trim() || undefined,
    ...place,
  });
  if (!result) return 'full';
  if (condition !== 'NM') setCondition(match.card.setId, result.copy.id, slot.key, condition);
  const photoId = binderPhotoId(match.card.setId, slot.key);
  await rememberPhoto('binder', photoId, stored);
  celebrateOwned({ price: slot.price });
  showToast({
    message: `Added to ${result.copy.name}${place.locationLabel ? ` · ${place.locationLabel}` : ''}`,
    actionLabel: 'Undo',
    onAction: () => {
      undoPurchase(result.groupId);
      void removeCardPhoto('binder', photoId);
    },
  });
  return 'added';
}

function addSpare(match: RankedMatch, slot: Slot, note: string) {
  return addToBulk({
    setId: match.card.setId,
    setName: match.card.setName,
    slotKey: slot.key,
    cardId: slot.cardId,
    cardName: slot.name,
    localId: slot.localId,
    variantLabel: slot.variantLabel,
    rarity: slot.rarity,
    image: slot.image ?? match.card.image,
    price: slot.price,
    conditionNote: note,
  });
}

async function rememberPhoto(scope: 'binder' | 'bulk', id: string, stored: Blob) {
  try {
    await saveCardPhoto(scope, id, stored);
  } catch {
    showToast({ message: 'The card was added, but the photo could not be saved on this device.' });
  }
}

function locationFor(state: CollectionState, setId: string, slotKey: string) {
  const data = getRemembered(setId);
  if (!data) return {};
  const slots = binderSlots(data, setCollectionOf(state, setId));
  const place = binderLocation(slots, slotKey, state.settings.layout, pageBreakKeys(setId, slots, data.isPromoSet));
  if (!place) return {};
  return { page: place.page, pocket: place.pocket, locationLabel: place.label };
}
