import { useMemo, useState } from 'react';
import type { Slot } from '../data/types';
import { money } from '../lib/format';
import { confirmChange } from '../lib/confirm';
import {
  buildSpareLines,
  filterSpareLines,
  sortSpareLines,
  type SpareLine,
  type SpareSort,
  type SpareSource,
} from '../lib/spares';
import {
  changeBulkNote,
  changeBulkQty,
  removeFromBulk,
  setExtras,
  useCollection,
} from '../store/collection';
import type { ActivityCardMeta } from '../store/activity';
import { SearchIcon } from './Icons';

/** Editable bulk + extras list for one set (binder Bulk tab, list mode). */
export function SetBulkPanel({ setId, setName, slots }: { setId: string; setName: string; slots: Slot[] }) {
  const collection = useCollection();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SpareSort>('name');
  const [source, setSource] = useState<'all' | SpareSource>('all');

  const lines = useMemo(() => {
    const built = buildSpareLines(collection, {
      setId,
      slotsBySet: { [setId]: slots },
      setNameOf: () => setName,
    });
    const filtered = filterSpareLines(built, {
      q: query,
      sources: source === 'all' ? undefined : [source],
    });
    return sortSpareLines(filtered, sort);
  }, [collection, setId, setName, slots, query, sort, source]);

  const totalQty = lines.reduce((sum, line) => sum + line.qty, 0);
  const totalValue = lines.reduce((sum, line) => sum + (line.price ?? 0) * line.qty, 0);

  return (
    <div className="set-bulk-panel">
      <p className="muted small" style={{ marginTop: 0 }}>
        Spare cards for this set — binder extras and scanned bulk. Quantities stay in their own stores and sync as before.
      </p>
      <div className="toolbar card" style={{ marginBottom: 12 }}>
        <div className="search" style={{ flex: 1, minWidth: 160 }}>
          <SearchIcon />
          <input
            className="input"
            placeholder="Search bulk / extras…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search bulk and extras"
          />
        </div>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value as SpareSort)} aria-label="Sort bulk">
          <option value="name">Name</option>
          <option value="qty">Quantity</option>
          <option value="value">Value</option>
          <option value="recent">Recently added</option>
        </select>
        <select
          className="select"
          value={source}
          onChange={(e) => setSource(e.target.value as 'all' | SpareSource)}
          aria-label="Filter source"
        >
          <option value="all">All sources</option>
          <option value="bulk">Scanned bulk</option>
          <option value="extra">Binder extras</option>
        </select>
        <span className="muted small" style={{ marginLeft: 'auto' }}>
          {totalQty} card{totalQty === 1 ? '' : 's'}
          {totalValue > 0 ? ` · ${money(totalValue)}` : ''}
        </span>
      </div>

      {lines.length === 0 ? (
        <div className="empty-state">No bulk or extras match these filters.</div>
      ) : (
        <ul className="bulk-list">
          {lines.map((line) => (
            <SpareRow key={line.key} line={line} setName={setName} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SpareRow({ line, setName }: { line: SpareLine; setName: string }) {
  const [note, setNote] = useState(line.conditionNote ?? '');
  const meta: ActivityCardMeta = {
    setName,
    cardName: line.cardName,
    localId: line.localId,
    variantLabel: line.variantLabel,
    rarity: line.rarity,
    price: line.price,
  };

  const setQty = (qty: number) => {
    if (line.source === 'bulk' && line.bulkId) {
      if (qty <= 0) void remove();
      else changeBulkQty(line.bulkId, qty);
      return;
    }
    setExtras(line.setId, line.slotKey, Math.max(0, qty), meta);
  };

  const remove = async () => {
    const ok = await confirmChange({
      title: line.source === 'bulk' ? 'Remove from bulk' : 'Clear extras',
      message: `Remove ${line.qty} × #${line.localId} ${line.cardName} (${line.variantLabel}) from ${
        line.source === 'bulk' ? 'bulk' : 'binder extras'
      }?`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    if (line.source === 'bulk' && line.bulkId) removeFromBulk(line.bulkId);
    else setExtras(line.setId, line.slotKey, 0, meta);
  };

  return (
    <li className="bulk-row card">
      <div className="bulk-art">{line.image ? <img src={line.image} alt="" /> : <span className="scan-ph sm" />}</div>
      <div className="bulk-main">
        <div>
          <b>
            #{line.localId} {line.cardName}
          </b>
          <span className="muted"> · {line.variantLabel}</span>{' '}
          <span className={`pill ${line.source === 'bulk' ? 'accent' : ''}`}>
            {line.source === 'bulk' ? 'Bulk' : 'Extra'}
          </span>
        </div>
        <div className="muted small">
          {line.rarity ? `${line.rarity} · ` : ''}
          {line.price != null ? money(line.price) : 'No price'}
          {line.qty > 1 && line.price != null ? ` · ${money(line.price * line.qty)} total` : ''}
        </div>
        {line.source === 'bulk' && (
          <label className="bulk-note">
            <span className="muted small">Note</span>
            <input
              className="input"
              value={note}
              maxLength={120}
              placeholder="Condition, optional"
              aria-label={`Note for ${line.cardName}`}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => {
                if (line.bulkId && note.trim() !== (line.conditionNote ?? '')) changeBulkNote(line.bulkId, note);
              }}
            />
          </label>
        )}
      </div>
      <div className="bulk-actions">
        <div className="bulk-qty">
          <button type="button" className="btn small" aria-label={`Decrease ${line.cardName}`} onClick={() => setQty(line.qty - 1)}>
            −
          </button>
          <span>{line.qty}</span>
          <button type="button" className="btn small" aria-label={`Increase ${line.cardName}`} onClick={() => setQty(line.qty + 1)}>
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
