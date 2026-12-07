import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { SearchIcon } from '../Icons';

export interface SearchComboboxProps<T> {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Accessible name for the input. */
  label: string;
  results: T[];
  /** Stable id for aria-activedescendant. */
  getResultId: (item: T, index: number) => string;
  renderResult: (item: T, active: boolean, index: number) => ReactNode;
  onSelect: (item: T) => void;
  /** Shown when there is a non-empty query and zero results. */
  emptyMessage?: string;
  /** Optional hint under the list (e.g. "Enter to jump"). */
  footerHint?: string;
  className?: string;
  autoFocus?: boolean;
  /** When true, keep the panel open while focused even with an empty query (unused by default). */
  openWhenEmpty?: boolean;
}

/**
 * Search field with clear button, arrow-key result navigation, Enter to select.
 * Results panel uses visualViewport so the mobile keyboard does not hide hits.
 */
export function SearchCombobox<T>({
  value,
  onChange,
  placeholder,
  label,
  results,
  getResultId,
  renderResult,
  onSelect,
  emptyMessage = 'No matches.',
  footerHint,
  className = '',
  autoFocus,
  openWhenEmpty = false,
}: SearchComboboxProps<T>) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});

  const showPanel = open && (value.trim().length > 0 || openWhenEmpty);
  const hasQuery = value.trim().length > 0;

  useEffect(() => {
    setActive(0);
  }, [results, value]);

  const placePanel = useCallback(() => {
    const input = inputRef.current;
    if (!input || !showPanel) return;
    const rect = input.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const viewTop = vv ? vv.offsetTop : 0;
    const spaceBelow = viewBottom - rect.bottom - 8;
    const spaceAbove = rect.top - viewTop - 8;
    const preferBelow = spaceBelow >= 160 || spaceBelow >= spaceAbove;
    const maxH = Math.max(120, Math.min(320, preferBelow ? spaceBelow : spaceAbove));
    setPanelStyle({
      position: 'fixed',
      left: Math.max(8, rect.left),
      width: Math.min(rect.width, window.innerWidth - 16),
      maxHeight: maxH,
      top: preferBelow ? rect.bottom + 4 : undefined,
      bottom: preferBelow ? undefined : window.innerHeight - rect.top + 4,
      zIndex: 60,
    });
  }, [showPanel]);

  useLayoutEffect(() => {
    placePanel();
  }, [placePanel, results, value, showPanel]);

  useEffect(() => {
    if (!showPanel) return;
    const on = () => placePanel();
    window.addEventListener('resize', on);
    window.visualViewport?.addEventListener('resize', on);
    window.visualViewport?.addEventListener('scroll', on);
    window.addEventListener('scroll', on, true);
    return () => {
      window.removeEventListener('resize', on);
      window.visualViewport?.removeEventListener('resize', on);
      window.visualViewport?.removeEventListener('scroll', on);
      window.removeEventListener('scroll', on, true);
    };
  }, [showPanel, placePanel]);

  useEffect(() => {
    if (!showPanel) return;
    const onPointer = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (inputRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
    };
  }, [showPanel]);

  const selectIndex = (index: number) => {
    const item = results[index];
    if (!item) return;
    onSelect(item);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (value) {
        e.preventDefault();
        onChange('');
        setOpen(false);
      } else {
        setOpen(false);
        inputRef.current?.blur();
      }
      return;
    }
    if (!showPanel && (e.key === 'ArrowDown' || e.key === 'Enter') && hasQuery) {
      setOpen(true);
    }
    if (!showPanel) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!results.length) return;
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!results.length) return;
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results.length) selectIndex(Math.min(active, results.length - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      if (results.length) setActive(results.length - 1);
    }
  };

  const activeId = showPanel && results[active] ? getResultId(results[active], active) : undefined;

  return (
    <div className={`cv-search ${className}`.trim()}>
      <div className="cv-search-field search">
        <SearchIcon />
        <input
          ref={inputRef}
          className="input"
          role="combobox"
          aria-label={label}
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          placeholder={placeholder}
          value={value}
          autoFocus={autoFocus}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {value && (
          <button
            type="button"
            className="cv-search-clear"
            aria-label="Clear search"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange('');
              setOpen(false);
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        )}
      </div>
      {showPanel && (
        <div
          ref={panelRef}
          className="cv-search-panel card"
          style={panelStyle}
          id={listId}
          role="listbox"
          aria-label={label}
        >
          {!hasQuery ? null : results.length === 0 ? (
            <div className="cv-search-empty" role="status">
              {emptyMessage}
            </div>
          ) : (
            <ul className="cv-search-list">
              {results.map((item, index) => (
                <li key={getResultId(item, index)} role="presentation">
                  <button
                    type="button"
                    id={getResultId(item, index)}
                    role="option"
                    aria-selected={index === active}
                    className={`cv-search-option ${index === active ? 'on' : ''}`}
                    onMouseEnter={() => setActive(index)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectIndex(index)}
                  >
                    {renderResult(item, index === active, index)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {footerHint && hasQuery && results.length > 0 && (
            <div className="cv-search-hint muted small">{footerHint}</div>
          )}
        </div>
      )}
    </div>
  );
}
