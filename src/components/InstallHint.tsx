// Small dismissible tip for iOS Safari: Share → Add to Home Screen.
import { useEffect, useState } from 'react';

const KEY = 'cv-a2hs-dismissed';

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    // iOS Safari legacy
    ('standalone' in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
  );
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  if (/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua)) return false;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return iOS && /Safari/i.test(ua);
}

export function InstallHint() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (import.meta.env.DEV) return;
    try {
      if (localStorage.getItem(KEY)) return;
    } catch {
      /* private mode */
    }
    if (isStandalone() || !isIosSafari()) return;
    setShow(true);
  }, []);

  if (!show) return null;

  const dismiss = () => {
    setShow(false);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="install-hint" role="status">
      <p>
        Install Card Vault: tap <b>Share</b> then <b>Add to Home Screen</b> for a full-screen app.
      </p>
      <button type="button" className="btn small ghost" onClick={dismiss} aria-label="Dismiss">
        Got it
      </button>
    </div>
  );
}
