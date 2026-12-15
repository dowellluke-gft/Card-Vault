import { useEffect, useMemo, useState } from 'react';
import { celebrateOwned } from '../lib/celebration';
import { confirmChange } from '../lib/confirm';
import { money } from '../lib/format';
import { openScanCards } from '../lib/scan/open';
import { binderPhotoId, loadCardPhoto, photoIds, saveCardPhoto } from '../lib/scan/photos';
import {
  buildSpareLines,
  filterSpareLines,
  sortSpareLines,
  type SpareLine,
  type SpareSort,
  type SpareSource,
} from '../lib/spares';
import { showToast } from '../lib/toast';
import { useCatalog } from '../lib/useCatalog';
import { useCachedSets } from '../lib/useSetData';
import { firstAvailableCopy } from '../store/purchase';
import {
  addToBulk,
  changeBulkNote,
  changeBulkQty,
  purchaseFirstAvailable,
  removeFromBulk,
  setExtras,
  startedSetIds,
  undoPurchase,
  useCollection,
} from '../store/collection';
import type { ActivityCardMeta } from '../store/activity';
import { SearchIcon } from './Icons';

/** Global Bulk page: scanned bulk + binder extras across started sets. */
export function BulkPage() {
  const collection = useCollection();
  const { catalog } = useCatalog();
  const started = startedSetIds(collection);
  const cached = useCachedSets(started);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SpareSort>('set');
  const [source, setSource] = useState<'all' | SpareSource>('all');
  const [setFilter, setSetFilter] = useState('');
  const [photos, setPhotos] = useState<Set<string>>(new Set());

  const setNameOf = (id: string) => catalog?.sets.find((s) => s.id === id)?.name ?? id;

  const slotsBySet = useMemo(() => {
    const map: Record<string, import('../data/types').Slot[] | undefined> = {};
    for (const id of started) {
      map[id] = cached[id]?.slots;
    }
    return map;
  }, [started, cached]);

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

  const setIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of collection.bulk ?? []) ids.add(e.setId);
    for (const [id, sc] of Object.entries(collection.sets)) {
      if (Object.values(sc.extras ?? {}).some((q) => q > 0)) ids.add(id);
    }
    return [...ids].sort((a, b) => setNameOf(a).localeCompare(setNameOf(b)));
  }, [collection.bulk, collection.sets, catalog]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines = useMemo(() => {
    const built = buildSpareLines(collection, { slotsBySet, setNameOf });
    const filtered = filterSpareLines(built, {
      q: query,
      sources: source === 'all' ? undefined : [source],
      setIds: setFilter ? [setFilter] : undefined,
    });
    return sortSpareLines(filtered, sort);
  }, [collection, slotsBySet, query, source, setFilter, sort, catalog]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = lines.reduce((sum, row) => sum + row.qty, 0);
  const totalValue = lines.reduce((sum, row) => sum + (row.price ?? 0) * row.qty, 0);

  return (
    <div className="bulk-page">
      <div className="lib-head">
        <h1>Bulk</h1>
        <span className="muted small">
          {total} spare card{total === 1 ? '' : 's'}
          {lines.length ? ` · ${lines.length} printing${lines.length === 1 ? '' : 's'}` : ''}
          {totalValue > 0 ? ` · ${money(totalValue)}` : ''}
        </span>
        <div className="spacer" />
        <button type="button" className="btn primary" onClick={() => openScanCards()}>
          Scan cards
        </button>
      </div>
      <p className="muted small">
        Scanned bulk and binder extras, shown together. Each source keeps its own quantity (no merge) so sync stays safe. Photos of physical cards stay on this device.
      </p>

      <div className="toolbar card" style={{ margin: '12px 0 16px' }}>
        <div className="search" style={{ flex: 1, minWidth: 160 }}>
          <SearchIcon />
          <input className="input" placeholder="Search bulk / extras…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search bulk" />
        </div>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value as SpareSort)} aria-label="Sort bulk">
          <option value="set">Set</option>
          <option value="name">Name</option>
          <option value="qty">Quantity</option>
          <option value="value">Value</option>
          <option value="recent">Recently added</option>
        </select>
        <select className="select" value={source} onChange={(e) => setSource(e.target.value as 'all' | SpareSource)} aria-label="Filter source">
          <option value="all">All sources</option>
          <option value="bulk">Scanned bulk</option>
          <option value="extra">Binder extras</option>
        </select>
        <select className="select" value={setFilter} onChange={(e) => setSetFilter(e.target.value)} aria-label="Filter by set">
          <option value="">All sets</option>
          {setIds.map((id) => (
            <option key={id} value={id}>
              {setNameOf(id)}
            </option>
          ))}
        </select>
      </div>

      {lines.length === 0 && (
        <p className="muted">
          Nothing in bulk or extras yet. Scan a card you do not need for a binder, choose “Add to bulk instead”, or add extras from a card’s details.
        </p>
      )}

      <ul className="bulk-list">
        {lines.map((row) => (
          <BulkSpareRow key={row.key} row={row} hasPhoto={row.source === 'bulk' && row.bulkId ? photos.has(row.bulkId) : false} />
        ))}
      </ul>
    </div>
  );
}

function BulkSpareRow({ row, hasPhoto }: { row: SpareLine; hasPhoto: boolean }) {
  const collection = useCollection();
  const sc = collection.sets[row.setId];
  const missing = sc && row.source === 'bulk' ? firstAvailableCopy(sc, row.slotKey) : null;
  const [note, setNote] = useState(row.conditionNote ?? '');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const meta: ActivityCardMeta = {
    setName: row.setName,
    cardName: row.cardName,
    localId: row.localId,
    variantLabel: row.variantLabel,
    rarity: row.rarity,
    price: row.price,
  };

  useEffect(() => {
    setNote(row.conditionNote ?? '');
  }, [row.conditionNote]);

  useEffect(() => {
    if (!hasPhoto || !row.bulkId) {
      setPhotoUrl(null);
      return;
    }
    let alive = true;
    let url: string | null = null;
    void loadCardPhoto('bulk', row.bulkId).then((blob) => {
      if (!alive || !blob) return;
      url = URL.createObjectURL(blob);
      setPhotoUrl(url);
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [hasPhoto, row.bulkId]);

  const setQty = (qty: number) => {
    if (row.source === 'bulk' && row.bulkId) {
      if (qty <= 0) void remove();
      else changeBulkQty(row.bulkId, qty);
      return;
    }
    setExtras(row.setId, row.slotKey, Math.max(0, qty), meta);
  };

  const moveOne = () => {
    if (!missing || !missing.ok || !row.bulkId) return;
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
    changeBulkQty(row.bulkId, row.qty - 1);
    void loadCardPhoto('bulk', row.bulkId).then((blob) => {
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
          cardId: row.slotKey,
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
      title: row.source === 'bulk' ? 'Remove from bulk' : 'Clear extras',
      message: `Remove ${row.qty} × #${row.localId} ${row.cardName} (${row.variantLabel}) from ${
        row.source === 'bulk' ? 'bulk' : 'binder extras'
      }?`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    if (row.source === 'bulk' && row.bulkId) removeFromBulk(row.bulkId);
    else setExtras(row.setId, row.slotKey, 0, meta);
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
          <span className="muted"> · {row.variantLabel}</span>{' '}
          <span className={`pill ${row.source === 'bulk' ? 'accent' : ''}`}>{row.source === 'bulk' ? 'Bulk' : 'Extra'}</span>
        </div>
        <div className="muted small">
          {row.setName}
          {row.rarity ? ` · ${row.rarity}` : ''}
          {row.price != null ? ` · ${money(row.price)}` : ''}
          {row.source === 'bulk' && row.addedAt ? ` · added ${formatWhen(row.addedAt)}` : ''}
        </div>
        {missing?.ok && (
          <div className="row" style={{ marginTop: 6 }}>
            <span className="pill accent">Missing in {missing.copy.name}</span>
            <button type="button" className="btn small" onClick={moveOne}>
              Move 1 to binder
            </button>
          </div>
        )}
        {row.source === 'bulk' && !sc && <div className="muted small">No binder for this set yet.</div>}
        {row.source === 'bulk' && (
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
                if (row.bulkId && note.trim() !== (row.conditionNote ?? '')) changeBulkNote(row.bulkId, note);
              }}
            />
          </label>
        )}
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
              else setQty(row.qty - 1);
            }}
          >
            −
          </button>
          <span>{row.qty}</span>
          <button type="button" className="btn small" aria-label={`Increase ${row.cardName}`} onClick={() => setQty(row.qty + 1)}>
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
