import { useEffect, useState } from 'react';
import { PENDING_ART, publicUrl, resolveCardImage } from '../../data/images';
import type { Catalog } from '../../data/types';
import type { Slot } from '../../data/types';
import { celebrateOwned } from '../../lib/celebration';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { celebrationBindingFromIndex, celebrationIndexFromLocalId } from '../../lib/scan/celebrationIndex';
import { loadCardVariants, lookupRanked } from '../../lib/scan/lookup';
import {
  canAutoAdd,
  nameSimilarity,
  needsPrintingPicker,
  preferredVariant,
  verifyChipsOf,
  type MatchConfidence,
  type RankedMatch,
  type VerifyChips,
} from '../../lib/scan/match';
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
  /** When true (AI identify), never offer catalog cards that conflict with the model name. */
  preferAiName = false,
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
  preferAiName?: boolean;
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
  const [needsPicker, setNeedsPicker] = useState(true);
  const [confidentMatch, setConfidentMatch] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [variants, setVariants] = useState<Slot[]>([]);
  const [variantKey, setVariantKey] = useState('');
  const [variantsLoading, setVariantsLoading] = useState(false);
  const [variantError, setVariantError] = useState<string | null>(null);
  const [variantTry, setVariantTry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [artCanvas, setArtCanvas] = useState<HTMLCanvasElement | null>(null);
  const [userPickedPrinting, setUserPickedPrinting] = useState(false);

  useEffect(() => {
    setNumber(initialNumber(initial));
    setTotal(initial.total != null ? String(initial.total) : '');
    setName(cleanInitialName(initial.name));
    setUserPickedPrinting(false);
  }, [initial]);

  useEffect(() => setDraftQuad(quad), [quad]);

  // Build a small canvas of the flattened photo for art + set-symbol ranking.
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
    const typedName = nameFromKey(debouncedKey);
    const typedNumber = numberFromKey(debouncedKey);
    const typedTotal = totalFromKey(debouncedKey);
    // Quick search may include a number ("Weedle 001", "052/128") — fold it into the lookup.
    const fromSearch = parseQuickSearch(typedName);
    const parsed = parsedFromFields(
      typedNumber || (fromSearch.number != null ? String(fromSearch.number) : ''),
      typedTotal || (fromSearch.total != null ? String(fromSearch.total) : ''),
      fromSearch.name || typedName,
    );
    if (!catalog) return;
    let alive = true;
    setSearching(true);
    setSearchError(null);
    void lookupRanked(catalog.sets, parsed, new Set(Object.keys(collection.sets)), artCanvas)
      .then((ranked) => {
        if (!alive) return;
        const matches = preferAiName ? filterAiNameConflicts(parsed.name, ranked.matches) : ranked.matches;
        const confidentMatch = preferAiName ? ranked.confidentMatch && matches.length > 0 && matches[0]!.nameMatch : ranked.confidentMatch;
        const needsPicker = preferAiName ? !confidentMatch || needsPrintingPicker(matches, ranked.confidence) : ranked.needsPicker;
        setMatches(matches);
        setConfidence(matches.length ? ranked.confidence : 'low');
        setNeedsPicker(needsPicker);
        setConfidentMatch(confidentMatch);
        setSelectedKey((current) => {
          if (current && matches.some((m) => matchKey(m) === current)) return current;
          // Never silently lock a printing when fields disagree — leave unselected for the picker.
          if (needsPicker || !confidentMatch) return null;
          return matches[0] ? matchKey(matches[0]) : null;
        });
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
  }, [debouncedKey, catalog, artCanvas, preferAiName]);

  const selected =
    matches.find((m) => matchKey(m) === selectedKey) ??
    (needsPicker || !confidentMatch ? null : matches[0] ?? null);
  const collectionIndex = initial.collectionIndex ?? null;
  const collectionHit = !!(
    selected &&
    collectionIndex != null &&
    (celebrationIndexFromLocalId(selected.card.localId) === collectionIndex ||
      selected.card.cardId === celebrationBindingFromIndex(collectionIndex)?.cardId)
  );
  const chips: VerifyChips | null = selected ? verifyChipsOf(selected, collectionHit) : null;

  useEffect(() => {
    if (!selected || !catalog) {
      setVariants([]);
      setVariantKey('');
      return;
    }
    // Printing already chosen from the ranked list — use it directly.
    if (selected.printing?.slotKey) {
      setVariants([]);
      setVariantKey(selected.printing.slotKey);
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
        if (needsPicker && !userPickedPrinting) {
          setVariantKey('');
        } else {
          setVariantKey(preferredVariant(slots)?.key ?? '');
        }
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
  }, [selected, catalog, variantTry, needsPicker, userPickedPrinting]);

  const slot: Slot | null = selected?.printing
    ? {
        key: selected.printing.slotKey,
        cardId: selected.card.cardId,
        localId: selected.card.localId,
        name: selected.card.name,
        rarity: '',
        variantKey: selected.printing.variantKey,
        variantLabel: selected.printing.variantLabel,
        image: selected.printing.image ?? selected.card.image,
        price: null,
        promo: selected.printing.promo,
        sort: 0,
      }
    : variants.find((s) => s.key === variantKey) ?? null;

  const dest = selected && slot ? scanDestination(collection.sets, selected.card.setId, slot.key) : null;
  const nameTyped = isPlausibleCardName(name) || name.trim().length >= 2;
  // Empty name OCR must not surface an unrelated art-hash "closest" — push search instead.
  const offerClosest = confidentMatch || (nameTyped && matches.length > 0);
  const displayMatches = offerClosest ? matches : [];
  const previewMatch = selected ?? (offerClosest ? matches[0] ?? null : null);
  const artwork =
    slot?.image ||
    selected?.printing?.image ||
    selected?.card.image ||
    previewMatch?.printing?.image ||
    previewMatch?.card.image;
  const showPicker = needsPicker || needsPrintingPicker(matches, confidence) || !userPickedPrinting;

  const save = async (forceBulk: boolean) => {
    if (!selected || !slot || saving) return;
    if (canAutoAdd(confidence)) return;
    if (showPicker && !userPickedPrinting && !selected.printing) {
      showToast({ message: 'Pick which printing this is before adding.' });
      return;
    }
    setSaving(true);
    try {
      const goBulk = forceBulk || !dest || dest.kind === 'bulk';
      if (!goBulk && dest?.kind === 'binder') {
        const added = await addToBinder(selected, slot, stored, note, condition);
        if (added === 'added') {
          onDone(`Added #${slot.localId} ${slot.name} (${slot.variantLabel}) to ${dest.copy.name}`);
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
      onDone(`Added #${slot.localId} ${slot.name} (${slot.variantLabel}) to bulk`);
    } finally {
      setSaving(false);
    }
  };

  const pickPrinting = (match: RankedMatch) => {
    setSelectedKey(matchKey(match));
    setUserPickedPrinting(true);
    if (!name.trim() || !isPlausibleCardName(name)) setName(match.card.name);
    if (!number.trim() && match.card.localId) {
      setNumber(formatLocalId(match.card.localId));
    }
    if (!total.trim() && match.card.official && !match.card.isPromoSet) setTotal(String(match.card.official));
    if (match.printing?.slotKey) setVariantKey(match.printing.slotKey);
  };

  return (
    <div className="scan-confirm">
      <p className={`scan-confidence pill ${confidence === 'high' ? 'good' : confidence === 'medium' ? 'accent' : 'bad'}`}>
        {!confidentMatch && !offerClosest
          ? 'No confident match — type the card name in Quick search below. Nothing is added automatically.'
          : !confidentMatch
            ? 'No confident match — type the name to search, or pick a closest candidate below. Nothing is added automatically.'
            : confidence === 'high' && !showPicker
              ? 'This looks right. Confirm the printing before it is added.'
              : showPicker
                ? 'Which printing is this? Nothing is added until you choose.'
                : confidence === 'medium'
                  ? 'Check the set and the printing. Nothing is added until you confirm.'
                  : 'Low confidence — type the name or pick a printing below. Nothing is added automatically.'}
      </p>

      {(chips || collectionIndex != null) && (
        <div className="scan-verify-chips" aria-label="What was verified">
          <VerifyChip label="Name" ok={!!chips?.name} />
          <VerifyChip label="Card number" ok={!!chips?.number} />
          {collectionIndex != null && <VerifyChip label="Collection index" ok={collectionHit} />}
          <VerifyChip label="Set" ok={!!chips?.set} />
          <VerifyChip label="Set symbol" ok={!!chips?.symbol} />
        </div>
      )}

      <div className="scan-compare scan-compare-3">
        <figure>
          <img src={rawUrl || previewUrl} alt="Original photo" />
          <figcaption>Original</figcaption>
        </figure>
        <figure>
          <img src={previewUrl} alt="Cropped card photo" />
          <figcaption>{useOriginal ? 'Original (no crop)' : 'Processed crop'}</figcaption>
        </figure>
        <figure>
          {artwork && previewMatch ? (
            <CandidateImg
              cardId={previewMatch.card.cardId}
              image={artwork}
              alt={`${previewMatch.card.name} artwork`}
            />
          ) : (
            <div className="scan-ph">{confidentMatch ? 'Pick a printing' : 'No confident match'}</div>
          )}
          <figcaption>
            {selected
              ? selected.printing?.variantLabel ?? 'Selected match'
              : previewMatch
                ? `Closest · ${previewMatch.card.name}`
                : 'No confident match'}
          </figcaption>
        </figure>
      </div>

      <div className={`scan-fields${!offerClosest ? ' scan-fields-priority' : ''}`}>
        <label>
          Number
          <input className="input" value={number} onChange={(e) => setNumber(e.target.value)} inputMode="text" aria-label="Card number" />
        </label>
        <label>
          Set total
          <input className="input" value={total} onChange={(e) => setTotal(e.target.value)} inputMode="numeric" aria-label="Set total" placeholder="Promos leave blank" />
        </label>
        <label className="scan-name">
          Quick search
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Quick search by name"
            placeholder="Type the card name, e.g. Jirachi"
            autoComplete="off"
            autoFocus={!offerClosest && !confidentMatch}
          />
        </label>
      </div>
      {!offerClosest && !confidentMatch && (
        <p className="suggest small" style={{ marginTop: 0 }}>
          Name wasn’t read — search for the card here. No unrelated “closest” guess is shown.
        </p>
      )}
      <p className="muted small">
        {initial.setCode ? `Read set code ${initial.setCode}${initial.regulationMark ? ` · mark ${initial.regulationMark}` : ''}. ` : ''}
        Printed like 011/086 or SVP 044. Type a name or number above if the list is wrong — you are never stuck.
      </p>

      <div className="scan-crop-tools">
        <label className="check-row" style={{ marginBottom: 0 }}>
          <input type="checkbox" checked={useOriginal} onChange={(e) => onUseOriginal(e.target.checked)} />
          <span>Use original photo</span>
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

      {displayMatches.length > 0 && (
        <div className="scan-printing-block">
          <p className="scan-printing-title">
            {confidentMatch ? 'Which printing is this?' : 'Closest matches — pick the card and printing'}
          </p>
          <div className="scan-visual-picks" role="listbox" aria-label="Printing candidates">
            {displayMatches.slice(0, 8).map((match) => {
              const key = matchKey(match);
              const label = match.printing?.variantLabel ?? 'Card';
              const src = match.printing?.image || match.card.image;
              return (
                <button
                  key={key}
                  type="button"
                  role="option"
                  aria-selected={key === selectedKey}
                  className={`scan-visual-pick${key === selectedKey ? ' on' : ''}`}
                  onClick={() => pickPrinting(match)}
                  title={`${match.card.name} · ${match.card.setName} · ${label}`}
                >
                  <CandidateImg cardId={match.card.cardId} image={src} alt="" />
                  <span className="scan-visual-label">
                    {match.card.name}
                    <br />
                    #{match.card.localId}
                    {label ? ` · ${shortVariant(label)}` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!catalog && <p className="muted small">Loading the card catalog…</p>}
      {searching && <p className="muted small">Looking up matches…</p>}
      {searchError && <div className="error-box">{searchError}</div>}

      <div className="scan-matches" role="listbox" aria-label="Possible cards">
        {displayMatches.length === 0 && !searching && catalog && (
          <p className="muted small">No catalog card matched yet. Type a few letters of the name.</p>
        )}
        {displayMatches.map((match) => {
          const key = matchKey(match);
          const src = match.printing?.image || match.card.image;
          return (
            <button
              key={key}
              type="button"
              role="option"
              aria-selected={key === selectedKey}
              className={`scan-match${key === selectedKey ? ' on' : ''}`}
              onClick={() => pickPrinting(match)}
            >
              <CandidateImg cardId={match.card.cardId} image={src} alt="" />
              <span>
                <b>
                  #{match.card.localId} {match.card.name}
                  {match.printing ? ` · ${match.printing.variantLabel}` : ''}
                </b>
                <span className="muted small">
                  {match.card.setName}
                  {match.symbolScore != null && match.symbolScore >= 0.45 ? ` · symbol ${Math.round(match.symbolScore * 100)}%` : ''}
                  {match.artScore != null && match.artScore >= 0.45 ? ` · art ${Math.round(match.artScore * 100)}%` : ''}
                  {match.nameScore < 0.45 ? ' · closest by other signals' : ''}
                </span>
              </span>
            </button>
          );
        })}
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
      {variants.length > 0 && !selected?.printing && (
        <div className="seg scan-variants" role="group" aria-label="Printing">
          {variants.map((v) => (
            <button
              key={v.key}
              type="button"
              className={v.key === variantKey ? 'on' : ''}
              onClick={() => {
                setVariantKey(v.key);
                setUserPickedPrinting(true);
              }}
            >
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

function VerifyChip({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span className={`scan-chip ${ok ? 'ok' : 'no'}`} title={ok ? `${label} matched` : `${label} not verified`}>
      <span aria-hidden="true">{ok ? '✓' : '✗'}</span> {label}
    </span>
  );
}

/** Catalog thumb with pending-art fallback when the CDN URL is missing or fails. */
function CandidateImg({ cardId, image, alt }: { cardId: string; image?: string; alt: string }) {
  const resolved = resolveCardImage({ cardId, image });
  const pending = publicUrl(PENDING_ART);
  return (
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      onError={(e) => {
        const el = e.currentTarget;
        if (el.dataset.fallback === '1') return;
        el.dataset.fallback = '1';
        el.src = pending;
      }}
    />
  );
}

/** Drop catalog hits that conflict with the AI-read name (including score 0). */
function filterAiNameConflicts(modelName: string | null | undefined, matches: RankedMatch[]): RankedMatch[] {
  const name = modelName?.trim();
  if (!name || name.length < 2) return [];
  return matches.filter((m) => nameSimilarity(name, m.card.name) >= 0.72);
}

function matchKey(match: RankedMatch) {
  return match.printing?.slotKey ?? match.card.cardId;
}

function shortVariant(label: string) {
  if (/reverse/i.test(label)) return 'Reverse';
  if (/holo/i.test(label) && !/reverse/i.test(label)) return 'Holo';
  if (/promo/i.test(label)) return 'Promo';
  if (/stamp/i.test(label)) return 'Stamped';
  if (/jumbo|oversize/i.test(label)) return 'Jumbo';
  if (/normal/i.test(label)) return 'Normal';
  return label.length > 14 ? `${label.slice(0, 12)}…` : label;
}

function formatLocalId(localId: string) {
  return localId.replace(/^0+(\d)/, '$1');
}

/** Pull an optional NNN or NNN/TTT out of the quick-search box while keeping the name tokens. */
function parseQuickSearch(raw: string): { name: string; number: number | null; total: number | null } {
  const text = raw.trim();
  if (!text) return { name: '', number: null, total: null };
  const fraction = text.match(/\b(\d{1,3})\s*[\/|]\s*(\d{2,3})\b/);
  if (fraction) {
    const name = text.replace(fraction[0], ' ').replace(/\s+/g, ' ').trim();
    return { name, number: Number(fraction[1]), total: Number(fraction[2]) };
  }
  const lone = text.match(/\b(\d{1,3})\b/);
  if (lone && !/^\d+$/.test(text)) {
    const name = text.replace(lone[0], ' ').replace(/\s+/g, ' ').trim();
    return { name, number: Number(lone[1]), total: null };
  }
  if (/^\d{1,3}$/.test(text)) return { name: '', number: Number(text), total: null };
  return { name: text, number: null, total: null };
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
  if (parsed.isPromo && parsed.setCode) {
    const value = `${parsed.setCode} ${String(parsed.number).padStart(3, '0')}`;
    return isPlausibleCollectorField(value) ? value : '';
  }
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
