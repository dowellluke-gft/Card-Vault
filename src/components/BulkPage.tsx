import { useEffect, useMemo, useState } from 'react';
import { celebrateOwned } from '../lib/celebration';
import { confirmChange } from '../lib/confirm';
import { openScanCards } from '../lib/scan/open';
import { binderPhotoId, loadCardPhoto, photoIds, saveCardPhoto } from '../lib/scan/photos';
import { showToast } from '../lib/toast';
import { firstAvailableCopy } from '../store/purchase';
import { addToBulk, changeBulkNote, changeBulkQty, purchaseFirstAvailable, removeFromBulk, undoPurchase, useCollection } from '../store/collection';
import type { BulkEntry } from '../store/types';
import { SearchIcon } from './Icons';

export function BulkPage() {
  const collection = useCollection();
  const rows = collection.bulk ?? [];
  const [query, setQuery] = useState('');
  const [photos, setPhotos] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    void photoIds('bulk')
      .then((ids) => {
        if (alive) setPhotos(ids);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [collection.bulk]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase().replace(/^#/, '');
    if (!needle) return rows;
    return rows.filter((row) => {
      const hay = `${row.cardName} ${row.localId} ${row.setName} ${row.variantLabel} ${row.conditionNote ?? ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [rows, query]);

  const total = rows.reduce((sum, row) => sum + row.qty, 0);

  return (
    <div className="bulk-page">
      <div className="lib-head">
        <h1>Bulk</h1>
        <span className="muted small">
          {total} spare card{total === 1 ? '' : 's'}
          {rows.length ? ` · ${rows.length} printing${rows.length === 1 ? '' : 's'}` : ''}
        </span>
        <div className="spacer" />
        <button type="button" className="btn primary" onClick={() => openScanCards()}>
          Scan cards
        </button>
      </div>
      <p className="muted small">
        Cards that are not filling a missing binder slot. Bulk syncs with your account. Photos of the physical cards stay on this device.
      </p>

      <div className="search" style={{ margin: '12px 0 16px' }}>
        <SearchIcon />
        <input className="input" placeholder="Search bulk…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search bulk" />
      </div>

      {rows.length === 0 && (
        <p className="muted">Nothing in bulk yet. Scan a card that you do not need for a binder, or choose “Add to bulk instead”.</p>
      )}
      {rows.length > 0 && shown.length === 0 && <p className="muted">Nothing in bulk matches that search.</p>}

      <ul className="bulk-list">
        {shown.map((row) => (
          <BulkRow key={row.id} row={row} hasPhoto={photos.has(row.id)} />
        ))}
      </ul>
    </div>
  );
}

function BulkRow({ row, hasPhoto }: { row: BulkEntry; hasPhoto: boolean }) {
  const collection = useCollection();
  const sc = collection.sets[row.setId];
  const missing = sc ? firstAvailableCopy(sc, row.slotKey) : null;
  const [note, setNote] = useState(row.conditionNote ?? '');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);

  useEffect(() => {
    setNote(row.conditionNote ?? '');
  }, [row.conditionNote]);

  useEffect(() => {
    if (!hasPhoto) {
      setPhotoUrl(null);
      return;
    }
    let alive = true;
    let url: string | null = null;
    void loadCardPhoto('bulk', row.id).then((blob) => {
      if (!alive || !blob) return;
      url = URL.createObjectURL(blob);
      setPhotoUrl(url);
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [hasPhoto, row.id]);

  const moveOne = () => {
    if (!missing || !missing.ok) return;
    const result = purchaseFirstAvailable({
      setId: row.setId,
      setName: row.setName,
      slotKey: row.slotKey,
      cardName: row.cardName,
      localId: row.localId,
      variantLabel: row.variantLabel,
      rarity: row.rarity,
      price: row.price,
      note: 'Moved from bulk',
    });
    if (!result) {
      showToast({ message: 'Every binder copy already has this card.' });
      return;
    }
    changeBulkQty(row.id, row.qty - 1);
    void loadCardPhoto('bulk', row.id).then((blob) => {
      if (blob) return saveCardPhoto('binder', binderPhotoId(row.setId, row.slotKey), blob);
    });
    celebrateOwned({ price: row.price });
    showToast({
      message: `Moved 1 to ${result.copy.name}`,
      actionLabel: 'Undo',
      onAction: () => {
        undoPurchase(result.groupId);
        addToBulk({
          setId: row.setId,
          setName: row.setName,
          slotKey: row.slotKey,
          cardId: row.cardId,
          cardName: row.cardName,
          localId: row.localId,
          variantLabel: row.variantLabel,
          rarity: row.rarity,
          image: row.image,
          price: row.price,
          qty: 1,
          conditionNote: row.conditionNote,
        });
      },
    });
  };

  const remove = async () => {
    const ok = await confirmChange({
      title: 'Remove from bulk',
      message: `Remove ${row.qty} × #${row.localId} ${row.cardName} (${row.variantLabel}) from bulk?`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (ok) removeFromBulk(row.id);
  };

  return (
    <li className="bulk-row card">
      <div className="bulk-art">
        {row.image ? <img src={row.image} alt="" /> : <span className="scan-ph sm" />}
        {photoUrl && <img className="bulk-photo" src={photoUrl} alt={`Your photo of ${row.cardName}`} />}
      </div>
      <div className="bulk-main">
        <div>
          <b>
            #{row.localId} {row.cardName}
          </b>
          <span className="muted"> · {row.variantLabel}</span>
        </div>
        <div className="muted small">
          {row.setName}
          {row.rarity ? ` · ${row.rarity}` : ''} · added {formatWhen(row.addedAt)}
        </div>
        {missing?.ok && (
          <div className="row" style={{ marginTop: 6 }}>
            <span className="pill accent">Missing in {missing.copy.name}</span>
            <button type="button" className="btn small" onClick={moveOne}>
              Move 1 to binder
            </button>
          </div>
        )}
        {!sc && <div className="muted small">No binder for this set yet.</div>}
        <label className="bulk-note">
          <span className="muted small">Note</span>
          <input
            className="input"
            value={note}
            maxLength={120}
            placeholder="Condition, optional"
            aria-label={`Note for ${row.cardName}`}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => {
              if (note.trim() !== (row.conditionNote ?? '')) changeBulkNote(row.id, note);
            }}
          />
        </label>
        {hasPhoto && !photoUrl && <span className="muted small">Photo on this device</span>}
        {hasPhoto && photoUrl && <span className="sr-only">Photo saved on this device</span>}
      </div>
      <div className="bulk-actions">
        <div className="bulk-qty">
          <button
            type="button"
            className="btn small"
            aria-label={`Decrease ${row.cardName}`}
            onClick={() => {
              if (row.qty <= 1) void remove();
              else changeBulkQty(row.id, row.qty - 1);
            }}
          >
            −
          </button>
          <span>{row.qty}</span>
          <button type="button" className="btn small" aria-label={`Increase ${row.cardName}`} onClick={() => changeBulkQty(row.id, row.qty + 1)}>
            +
          </button>
        </div>
        <button type="button" className="btn small ghost danger" onClick={() => void remove()}>
          Delete
        </button>
      </div>
    </li>
  );
}

function formatWhen(at: number) {
  return new Date(at).toLocaleDateString(undefined, { dateStyle: 'medium' });
}
