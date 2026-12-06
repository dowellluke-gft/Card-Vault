import { useState } from 'react';
import { DEFAULT_INVITE_ROLE } from '../cloud/invites';
import { createInvite } from '../cloud/sync';
import { canNativeShare, copyText, shareOrCopy } from '../lib/share';

/** Create/copy/share a single-use 14-day view-only invite link (`#/join/<code>`). */
export function InviteCreateControls({ onCreated }: { onCreated?: (link: string) => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const native = canNativeShare();

  return (
    <div className="invite-create">
      <div className="row">
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setErr(null);
            setCopied(false);
            setBusy(true);
            try {
              const next = await createInvite(DEFAULT_INVITE_ROLE);
              setLink(next);
              onCreated?.(next);
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Creating…' : 'Create view-only invite link'}
        </button>
      </div>
      <p className="muted small" style={{ margin: '6px 0 0' }}>
        Links are view-only. Each works once and expires in 14 days.
      </p>
      {link && (
        <div className="row" style={{ marginTop: 8 }}>
          <input className="input" style={{ flex: 1 }} readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Invite link" />
          <button
            className="btn small"
            onClick={async () => {
              if (await copyText(link)) setCopied(true);
            }}
          >
            {copied ? '✓ Copied' : 'Copy'}
          </button>
          {native && (
            <button
              className="btn small"
              onClick={() => void shareOrCopy({ title: 'Join my Card Vault collection', url: link })}
            >
              Share
            </button>
          )}
        </div>
      )}
      {err && <div className="error-box" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}
