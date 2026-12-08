import { useEffect, useState } from 'react';
import type { Catalog } from '../../data/types';
import type { Slot } from '../../data/types';
import { celebrateOwned } from '../../lib/celebration';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { lookupCandidates, loadCardVariants } from '../../lib/scan/lookup';
import { canAutoAdd, preferredVariant, rankMatches, type MatchConfidence, type RankedMatch } from '../../lib/scan/match';
import { parsedFromFields, type ParsedCardText } from '../../lib/scan/parseOcr';
import { binderPhotoId, removeCardPhoto, saveCardPhoto } from '../../lib/scan/photos';
import { scanDestination } from '../../lib/scan/destination';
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

export function ScanConfirm({
  previewUrl,
  stored,
  initial,
  catalog,
  onDone,
  onSkip,
}: {
  previewUrl: string;
  stored: Blob;
  initial: ParsedCardText;
  catalog: Catalog | null | undefined;
  onDone: (summary: string) => void;
  onSkip: () => void;
}) {
  const collection = useCollection();
  const [number, setNumber] = useState(initialNumber(initial));
  const [total, setTotal] = useState(initial.total != null ? String(initial.total) : '');
  const [name, setName] = useState(initial.name ?? '');
  const [note, setNote] = useState('');
  const [condition, setConditionChoice] = useState<Condition>('NM');
  const editKey = `${number}|${total}|${name}`;
  const debouncedKey = useDebouncedValue(editKey, 450);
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

  useEffect(() => {
    const parsed = parsedFromFields(numberFromKey(debouncedKey), totalFromKey(debouncedKey), nameFromKey(debouncedKey));
    if (!catalog) return;
    let alive = true;
    setSearching(true);
    setSearchError(null);
    void lookupCandidates(catalog.sets, parsed, new Set(Object.keys(collection.sets)))
      .then((cards) => {
        if (!alive) return;
        const ranked = rankMatches(parsed, cards);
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
    // collection.sets is read when the printed number changes; a binder edit mid-search should not restart OCR matching.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedKey, catalog]);

  const selected = matches.find((m) => m.card.cardId === selectedId) ?? null;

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
  const artwork = slot?.image || selected?.card.image;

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

  return (
    <div className="scan-confirm">
      <p className={`scan-confidence pill ${confidence === 'high' ? 'good' : confidence === 'medium' ? 'accent' : 'bad'}`}>
        {confidence === 'high'
          ? 'This looks right. Confirm the printing before it is added.'
          : confidence === 'medium'
            ? 'Check the set and the printing. Nothing is added until you confirm.'
            : 'Low confidence — pick the right card or correct the number. Nothing is added automatically.'}
      </p>

      <div className="scan-compare">
        <figure>
          {artwork ? <img src={artwork} alt={`${selected?.card.name ?? 'Card'} artwork`} /> : <div className="scan-ph">No artwork yet</div>}
          <figcaption>Our artwork</figcaption>
        </figure>
        <figure>
          <img src={previewUrl} alt="Your photo of the card" />
          <figcaption>Your photo</figcaption>
        </figure>
      </div>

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
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Card name" />
        </label>
      </div>
      <p className="muted small">Printed like 011/086. Fix anything the reader missed, then pick the card below.</p>
      {!catalog && <p className="muted small">Loading the card catalog…</p>}
      {searching && <p className="muted small">Looking up matches…</p>}
      {searchError && <div className="error-box">{searchError}</div>}

      <div className="scan-matches" role="listbox" aria-label="Possible cards">
        {matches.length === 0 && !searching && catalog && (
          <p className="muted small">No catalog card matched. Check the number and the set total.</p>
        )}
        {matches.map((match) => (
          <button
            key={match.card.cardId}
            type="button"
            role="option"
            aria-selected={match.card.cardId === selectedId}
            className={`scan-match${match.card.cardId === selectedId ? ' on' : ''}`}
            onClick={() => setSelectedId(match.card.cardId)}
          >
            {match.card.image ? <img src={match.card.image} alt="" /> : <span className="scan-ph sm" />}
            <span>
              <b>
                #{match.card.localId} {match.card.name}
              </b>
              <span className="muted small">
                {match.card.setName}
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

function initialNumber(parsed: ParsedCardText) {
  if (parsed.number == null) return '';
  const digits = String(parsed.number);
  return parsed.prefix ? `${parsed.prefix}${digits}` : digits;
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
