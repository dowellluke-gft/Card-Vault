import { useState } from 'react';
import { createInvite } from '../cloud/sync';
import { canNativeShare, copyText, shareOrCopy } from '../lib/share';

/** Role picker + create/copy/share for a single-use 14-day invite link (`#/join/<code>`). */
export function InviteCreateControls({ onCreated }: { onCreated?: (link: string) => void }) {
  const [role, setRole] = useState<'viewer' | 'editor'>('editor');
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const native = canNativeShare();

  return (
    <div className="invite-create">
      <div className="row">
        <select className="select" value={role} onChange={(e) => setRole(e.target.value as 'viewer' | 'editor')} aria-label="What they can do">
          <option value="editor">Can edit</option>
          <option value="viewer">Can view</option>
        </select>
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setErr(null);
            setCopied(false);
            setBusy(true);
            try {
              const next = await createInvite(role);
              setLink(next);
              onCreated?.(next);
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Creating…' : 'Create invite link'}
        </button>
      </div>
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
