import { useState } from 'react';
import { BINDER_COLOR_PRESETS, normalizeBinderColor } from '../lib/binderColor';
import { setBinderColor } from '../store/collection';
import { Modal } from './Modal';

/** Discoverable control next to Manage copies — opens a small color chooser. */
export function BinderColorPicker({ setId, color }: { setId: string; color?: string }) {
  const [open, setOpen] = useState(false);
  const current = normalizeBinderColor(color);
  const swatch = current ?? '#20283a';

  return (
    <>
      <button
        type="button"
        className="btn small binder-color-btn"
        onClick={() => setOpen(true)}
        title="Match this binder’s color to the one you use in real life"
        aria-label="Binder color"
      >
        <span className="binder-color-swatch" style={{ background: swatch }} aria-hidden />
        Binder color
      </button>
      {open && (
        <Modal title="Binder color" onClose={() => setOpen(false)}>
          <p className="muted small" style={{ marginTop: 0 }}>
            Pick a color that matches your physical binder. It only changes this set’s shell and accents — card pages stay the same.
          </p>
          <div className="binder-color-grid" role="listbox" aria-label="Binder color presets">
            {BINDER_COLOR_PRESETS.map((p) => {
              const hex = p.color;
              const selected = hex == null ? !current : current === normalizeBinderColor(hex);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`binder-color-option ${selected ? 'on' : ''}`}
                  onClick={() => {
                    setBinderColor(setId, hex);
                    if (hex == null) setOpen(false);
                  }}
                >
                  <span
                    className={`binder-color-swatch lg ${hex == null ? 'is-default' : ''}`}
                    style={hex ? { background: hex } : undefined}
                    aria-hidden
                  />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>
          <div className="binder-color-custom row" style={{ marginTop: 14, gap: 10, alignItems: 'center' }}>
            <label htmlFor={`binder-custom-${setId}`} style={{ fontWeight: 600 }}>
              Custom
            </label>
            <input
              id={`binder-custom-${setId}`}
              type="color"
              className="binder-color-input"
              value={current ?? '#20283a'}
              aria-label="Custom binder color"
              onChange={(e) => setBinderColor(setId, normalizeBinderColor(e.target.value) ?? e.target.value)}
            />
            <span className="muted small mono">{current ?? 'default'}</span>
            <div className="spacer" />
            {current && (
              <button type="button" className="btn small ghost" onClick={() => setBinderColor(setId, null)}>
                Reset to default
              </button>
            )}
            <button type="button" className="btn primary small" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
