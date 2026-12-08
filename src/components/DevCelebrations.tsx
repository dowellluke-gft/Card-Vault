import { celebrateOwned, CELEBRATION_TIERS, selectCelebrationTier } from '../lib/celebration';

/**
 * Dev-only harness (import.meta.env.DEV) — preview each celebration tier without owning cards.
 * Open with `#/dev/celebrations`. Stripped from production builds by the conditional import in App.
 */
export function DevCelebrations() {
  return (
    <div style={{ maxWidth: 640, margin: '24px auto', padding: 16 }}>
      <h1>Celebration tiers (dev)</h1>
      <p className="muted">
        Preview value-scaled binder celebrations. Not shipped in production. Origin = button center.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 }}>
        {CELEBRATION_TIERS.map((t) => {
          const samplePrice = t.maxPrice === Infinity ? t.minPrice : (t.minPrice + t.maxPrice) / 2;
          const resolved = selectCelebrationTier(samplePrice);
          return (
            <button
              key={t.id}
              type="button"
              className="btn primary"
              onClick={(e) => celebrateOwned({ price: samplePrice, origin: { x: e.clientX, y: e.clientY } })}
              style={{ textAlign: 'left', padding: '12px 14px', whiteSpace: 'normal', height: 'auto' }}
            >
              <b>{t.label}</b>
              <div className="muted small" style={{ whiteSpace: 'normal' }}>
                {t.id} · sample ${samplePrice.toFixed(2)} → {resolved.id} · {t.particleCount} particles ·{' '}
                {(t.durationMs / 1000).toFixed(1)}s · {t.kind}
                {t.fireworkBursts ? ` · ${t.fireworkBursts} bursts` : ''}
                {t.sparkle ? ' · sparkle' : ''}
              </div>
            </button>
          );
        })}
        <button
          type="button"
          className="btn"
          onClick={(e) => celebrateOwned({ price: null, origin: { x: e.clientX, y: e.clientY } })}
        >
          No price (tiny)
        </button>
      </div>
      <p className="muted small" style={{ marginTop: 18 }}>
        <a href="#/">← Back to library</a>
      </p>
    </div>
  );
}
