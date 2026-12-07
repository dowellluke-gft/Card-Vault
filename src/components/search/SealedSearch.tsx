import { useEffect, useMemo, useState } from 'react';
import { sealedKind, type SealedProduct } from '../../data/sealed';
import { rankSealed, type RankedHit, type SearchableSealed } from '../../lib/search';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { SearchCombobox } from './SearchCombobox';

export interface SealedSearchProps {
  products: SealedProduct[];
  setName: string;
  setId: string;
  qtyOf: (id: string | number) => number;
  onPick: (product: SealedProduct) => void;
  /** Controlled filter query mirrored to the parent list filter. */
  filterQuery: string;
  onFilterQueryChange: (q: string) => void;
}

export function SealedSearch({
  products,
  setName,
  setId,
  qtyOf,
  onPick,
  filterQuery,
  onFilterQueryChange,
}: SealedSearchProps) {
  const [q, setQ] = useState(filterQuery);
  const debounced = useDebouncedValue(q, 200);

  // Keep the panel list filter in sync with debounced text (type-ahead filters the grid too).
  useEffect(() => {
    onFilterQueryChange(debounced);
  }, [debounced, onFilterQueryChange]);

  const searchable = useMemo<SearchableSealed[]>(
    () =>
      products.map((p) => ({
        id: String(p.id),
        name: p.name,
        kind: sealedKind(p.name),
        setId,
        setName,
      })),
    [products, setId, setName],
  );

  const ranked = useMemo(() => rankSealed(debounced, searchable, 40), [debounced, searchable]);
  const byId = useMemo(() => new Map(products.map((p) => [String(p.id), p])), [products]);

  type Row = RankedHit<SearchableSealed> & { product: SealedProduct };
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const hit of ranked) {
      const product = byId.get(hit.item.id);
      if (product) out.push({ ...hit, product });
    }
    return out;
  }, [ranked, byId]);

  return (
    <SearchCombobox
      className="cv-search-sealed"
      value={q}
      onChange={(next) => {
        setQ(next);
        if (!next.trim()) onFilterQueryChange('');
      }}
      label="Search sealed products"
      placeholder="Search by name, type, or set…"
      results={rows}
      getResultId={(row) => `sealed-hit-${row.item.id}`}
      emptyMessage={debounced.trim() ? `No sealed products match “${debounced.trim()}”.` : 'No matches.'}
      footerHint="↑↓ to move · Enter to jump · Esc clears"
      onSelect={(row) => {
        onPick(row.product);
        setQ(row.product.name);
        onFilterQueryChange(row.product.name);
      }}
      renderResult={(row) => {
        const qty = qtyOf(row.product.id);
        return (
          <span className="cv-search-row">
            <span className="cv-search-main">
              <span className="cv-search-title">{row.product.name}</span>
              <span className="cv-search-sub muted small">
                {row.item.kind} · {setName}
              </span>
            </span>
            <span className={`pill ${qty ? 'good' : 'bad'}`}>{qty ? `Own ${qty}` : 'Not owned'}</span>
          </span>
        );
      }}
    />
  );
}
