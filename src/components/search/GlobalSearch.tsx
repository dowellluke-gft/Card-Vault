import { useMemo, useState } from 'react';
import { sealedKind, type SealedData } from '../../data/sealed';
import type { SetData, SetSummary } from '../../data/types';
import { stashBinderJump } from '../../lib/binderJump';
import { href } from '../../lib/router';
import { rankGlobal, type GlobalHit, type SearchableCard, type SearchableSealed } from '../../lib/search';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { binderSlots } from '../../store/binderSlots';
import { setCollectionOf, useCollection } from '../../store/collection';
import { SearchCombobox } from './SearchCombobox';

export interface GlobalSearchProps {
  sets: SetSummary[];
  /** Cached / remembered set payloads (cards). */
  cachedSets: Record<string, SetData>;
  /** Sealed payloads keyed by set id. */
  sealedMap: Record<string, SealedData | null>;
  className?: string;
  placeholder?: string;
  compact?: boolean;
}

export function GlobalSearch({
  sets,
  cachedSets,
  sealedMap,
  className = '',
  placeholder = 'Quick search cards, sealed, sets…',
  compact = false,
}: GlobalSearchProps) {
  const [q, setQ] = useState('');
  const debounced = useDebouncedValue(q, 220);
  const collection = useCollection();
  const order = collection.settings.order ?? 'card';

  const cards = useMemo(() => {
    const out: SearchableCard[] = [];
    for (const set of sets) {
      const data = cachedSets[set.id];
      if (!data) continue;
      const sc = setCollectionOf(collection, set.id);
      const slots = binderSlots(data, sc, order);
      for (const s of slots) {
        out.push({
          key: s.key,
          name: s.name,
          localId: s.localId,
          rarity: s.rarity,
          variantLabel: s.variantLabel,
          setId: set.id,
          setName: set.name,
        });
      }
    }
    return out;
  }, [sets, cachedSets, collection, order]);

  const sealed = useMemo(() => {
    const out: SearchableSealed[] = [];
    for (const set of sets) {
      const data = sealedMap[set.id];
      if (!data?.products?.length) continue;
      for (const p of data.products) {
        out.push({
          id: String(p.id),
          name: p.name,
          kind: sealedKind(p.name),
          setId: set.id,
          setName: set.name,
        });
      }
    }
    return out;
  }, [sets, sealedMap]);

  const searchableSets = useMemo(
    () => sets.map((s) => ({ id: s.id, name: s.name, seriesName: s.seriesName })),
    [sets],
  );

  const hits = useMemo(
    () => rankGlobal(debounced, { cards, sealed, sets: searchableSets }, 28),
    [debounced, cards, sealed, searchableSets],
  );

  const go = (hit: GlobalHit) => {
    if (!hit.setId) return;
    if (hit.kind === 'card' && hit.slotKey) {
      stashBinderJump(hit.setId, { tab: 'cards', slotKey: hit.slotKey });
    } else if (hit.kind === 'sealed' && hit.sealedId) {
      stashBinderJump(hit.setId, { tab: 'sealed', sealedId: hit.sealedId });
    }
    window.location.hash = href.set(hit.setId);
    setQ('');
  };

  return (
    <SearchCombobox
      className={`cv-search-global ${compact ? 'compact' : ''} ${className}`.trim()}
      value={q}
      onChange={setQ}
      label="Quick search"
      placeholder={placeholder}
      results={hits}
      getResultId={(hit) => hit.id}
      emptyMessage={
        debounced.trim()
          ? `No matches for “${debounced.trim()}”. Sets always search; card & sealed hits need sets cached on this device.`
          : 'No matches.'
      }
      footerHint="↑↓ · Enter opens · Esc clears"
      onSelect={go}
      renderResult={(hit) => (
        <span className="cv-search-row">
          <span className="cv-search-main">
            <span className="cv-search-title">{hit.title}</span>
            <span className="cv-search-sub muted small">{hit.subtitle}</span>
          </span>
          <span className="pill accent">{hit.kind === 'card' ? 'Card' : hit.kind === 'sealed' ? 'Sealed' : 'Set'}</span>
        </span>
      )}
    />
  );
}
