import { useState, type ReactNode } from 'react';
import { clearMulti, isAllSelected, isUnrestricted, selectAllMulti, toggleMulti, type ActiveChip } from '../lib/listFilters';

export interface FilterOption {
  value: string;
  label: string;
}

interface MultiSelectDimensionProps {
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  hint?: string;
}

/**
 * Checkbox multi-select with All / Clear.
 * All = every option checked (button active). Clear = none checked (unrestricted list).
 */
export function MultiSelectDimension({ label, options, selected, onChange, hint }: MultiSelectDimensionProps) {
  const optionValues = options.map((o) => o.value);
  const cleared = isUnrestricted(selected);
  const allOn = isAllSelected(selected, optionValues);
  if (!options.length) return null;

  return (
    <fieldset className="filter-dim">
      <legend className="filter-dim-legend">
        <span>{label}</span>
        <span className="filter-dim-actions">
          <button
            type="button"
            className={`btn small ${allOn ? 'on' : ''}`}
            onClick={() => onChange(selectAllMulti(optionValues))}
            aria-pressed={allOn}
            title="Select every value in this filter"
          >
            All
          </button>
          <button
            type="button"
            className="btn small"
            onClick={() => onChange(clearMulti())}
            disabled={cleared}
            title="Clear selection (no restriction)"
          >
            Clear
          </button>
        </span>
      </legend>
      {hint && <p className="muted small filter-dim-hint">{hint}</p>}
      <div className="filter-checks" role="group" aria-label={label}>
        {options.map((o) => {
          const on = selected.includes(o.value);
          return (
            <label key={o.value} className={`filter-check ${on ? 'on' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => onChange(toggleMulti(selected, o.value))} />
              <span>{o.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

interface ActiveFilterSummaryProps {
  chips: ActiveChip[];
  onRemove: (chip: ActiveChip) => void;
  onReset: () => void;
  countLabel?: string;
  totalLabel?: string;
}

/** Tappable chips summarizing active filters + optional filtered count/cost. */
export function ActiveFilterSummary({ chips, onRemove, onReset, countLabel, totalLabel }: ActiveFilterSummaryProps) {
  if (!chips.length && !countLabel) return null;
  return (
    <div className="filter-summary" aria-live="polite">
      <div className="filter-summary-meta">
        {countLabel && <span className="filter-count">{countLabel}</span>}
        {totalLabel && <b className="filter-total">{totalLabel}</b>}
        {chips.length > 0 && (
          <button type="button" className="btn small touch-inline" onClick={onReset}>
            Reset filters
          </button>
        )}
      </div>
      {chips.length > 0 && (
        <div className="filter-chips" role="list" aria-label="Active filters">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              role="listitem"
              className="filter-chip"
              onClick={() => onRemove(c)}
              aria-label={`Remove filter ${c.label}`}
              title={`Remove ${c.label}`}
            >
              <span>{c.label}</span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface CollapsibleFiltersProps {
  title?: string;
  activeCount: number;
  children: ReactNode;
  always?: ReactNode;
}

/** Mobile-first filter panel: collapsed by default under 641px so filters do not eat the screen. */
export function CollapsibleFilters({ title = 'Filters', activeCount, children, always }: CollapsibleFiltersProps) {
  const [open, setOpen] = useState(() => (typeof window !== 'undefined' ? window.matchMedia('(min-width: 641px)').matches : true));

  return (
    <div className="filter-panel card no-print">
      {always}
      <div className="filter-collapse-bar">
        <button
          type="button"
          className="btn touch filter-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span>
            {title}
            {activeCount > 0 ? <span className="pill accent" style={{ marginLeft: 8 }}>{activeCount}</span> : null}
          </span>
          <span className="muted small">{open ? 'Hide' : 'Show'}</span>
        </button>
      </div>
      {open && <div className="filter-body">{children}</div>}
    </div>
  );
}
