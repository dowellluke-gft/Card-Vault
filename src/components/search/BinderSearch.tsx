import { useMemo, useState } from 'react';
import type { Slot } from '../../data/types';
import type { SetCollection } from '../../store/types';
import { ALL, BULK, ownedCountFor, type CopyView } from '../../store/stats';
import { rankCards, type RankedHit, type SearchableCard } from '../../lib/search';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { binderLocation } from '../../store/binderLocation';
import type { Layout } from '../../store/types';
import { SearchCombobox } from './SearchCombobox';

export interface BinderSearchProps {
  slots: Slot[];
  sc: SetCollection;
  view: CopyView;
  layout: Layout;
  breakBefore?: Set<string>;
  onJump: (slot: Slot) => void;
}

function copyStatus(
  sc: SetCollection,
  slotKey: string,
  view: CopyView,
): { label: string; kind: 'owned' | 'missing' | 'partial' } {
  if (view === BULK) {
    const extras = sc.extras[slotKey] ?? 0;
    if (extras > 0) return { label: `${extras} extra`, kind: 'owned' };
    return { label: 'Bulk / extra', kind: 'partial' };
  }
  if (view === ALL) {
    const have = ownedCountFor(sc, slotKey);
    const total = sc.copies.length;
    if (have >= total) return { label: `${have}/${total} owned`, kind: 'owned' };
    if (have === 0) return { label: `0/${total} owned`, kind: 'missing' };
    return { label: `${have}/${total} owned`, kind: 'partial' };
  }
  const owned = !!sc.owned[view]?.[slotKey];
  return owned ? { label: 'Owned', kind: 'owned' } : { label: 'Missing', kind: 'missing' };
}

export function BinderSearch({ slots, sc, view, layout, breakBefore, onJump }: BinderSearchProps) {
  const [q, setQ] = useState('');
  const debounced = useDebouncedValue(q, 200);

  const searchable = useMemo<SearchableCard[]>(
    () =>
      slots.map((s) => ({
        key: s.key,
        name: s.name,
        localId: s.localId,
        rarity: s.rarity,
        variantLabel: s.variantLabel,
      })),
    [slots],
  );

  const ranked = useMemo(() => rankCards(debounced, searchable, 50), [debounced, searchable]);

  const byKey = useMemo(() => new Map(slots.map((s) => [s.key, s])), [slots]);

  type Row = RankedHit<SearchableCard> & { slot: Slot };
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const hit of ranked) {
      const slot = byKey.get(hit.item.key);
      if (slot) out.push({ ...hit, slot });
    }
    return out;
  }, [ranked, byKey]);

  return (
    <SearchCombobox
      className="cv-search-binder"
      value={q}
      onChange={setQ}
      label="Search cards in this set"
      placeholder="Search name, number, rarity, variant…"
      results={rows}
      getResultId={(row) => `binder-hit-${row.slot.key}`}
      emptyMessage={debounced.trim() ? `No cards match “${debounced.trim()}”.` : 'No matches.'}
      footerHint="↑↓ to move · Enter to jump to page · Esc clears"
      onSelect={(row) => {
        onJump(row.slot);
        setQ('');
      }}
      renderResult={(row) => {
        const status = copyStatus(sc, row.slot.key, view);
        const loc = binderLocation(slots, row.slot.key, layout, breakBefore);
        const perCopy =
          view === ALL
            ? sc.copies.map((c) => ({
                name: c.name,
                owned: !!sc.owned[c.id]?.[row.slot.key],
              }))
            : null;
        return (
          <span className="cv-search-row">
            <span className="cv-search-main">
              <span className="cv-search-title">
                #{row.slot.localId} {row.slot.name}
              </span>
              <span className="cv-search-sub muted small">
                {row.slot.variantLabel}
                {row.slot.rarity ? ` · ${row.slot.rarity}` : ''}
                {loc ? ` · ${loc.label}` : ''}
              </span>
              {perCopy && perCopy.length > 1 && (
                <span className="cv-search-copies" aria-label="Ownership by copy">
                  {perCopy.map((c) => (
                    <span key={c.name} className={`pill ${c.owned ? 'good' : 'bad'}`}>
                      {c.name}: {c.owned ? 'owned' : 'missing'}
                    </span>
                  ))}
                </span>
              )}
            </span>
            <span className={`pill cv-search-status ${status.kind === 'owned' ? 'good' : status.kind === 'missing' ? 'bad' : 'accent'}`}>
              {status.label}
            </span>
          </span>
        );
      }}
    />
  );
}
