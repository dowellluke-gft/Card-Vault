import { useEffect, useRef, useState } from 'react';
import { cloudEnabled } from '../cloud/config';
import { useCloud } from '../cloud/sync';
import { appUrl, canNativeShare, copyText, shareOrCopy } from '../lib/share';
import { AuthModal } from './Account';
import { InviteCreateControls } from './InviteCreate';
import { SharingAccessLists } from './SharingAccess';

/** Top-bar Share / Invite control — share the app URL, or invite someone into your collection. */
export function ShareInviteButton() {
  const [open, setOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="share-invite" ref={wrap}>
      <button
        className="btn small share-invite-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        Share / Invite
      </button>
      {open && (
        <ShareInvitePanel
          onClose={() => setOpen(false)}
          onSignIn={() => {
            setOpen(false);
            setAuthOpen(true);
          }}
        />
      )}
      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} />}
    </div>
  );
}

function ShareInvitePanel({ onClose, onSignIn }: { onClose: () => void; onSignIn: () => void }) {
  const cloud = useCloud();
  const url = appUrl();
  const [copied, setCopied] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [inviteRefresh, setInviteRefresh] = useState(0);
  const native = canNativeShare();
  const own = cloud.collections.find((c) => c.role === 'owner');
  const signedIn = !!cloud.user;

  return (
    <div className="share-panel card" role="dialog" aria-label="Share and invite">
      <div className="modal-head">
        <h2>Share / Invite</h2>
        <button type="button" className="close-x" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="share-panel-body">
        <section className="share-section">
          <h3 className="dh" style={{ marginTop: 0 }}>Share this app</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            Send Card Vault to someone so they can track their own collection.
          </p>
          <div className="row">
            <input className="input" style={{ flex: 1 }} readOnly value={url} onFocus={(e) => e.target.select()} aria-label="App link" />
            <button
              className="btn small"
              onClick={async () => {
                setShareNote(null);
                if (await copyText(url)) setCopied(true);
              }}
            >
              {copied ? '✓ Copied' : 'Copy link'}
            </button>
            {native && (
              <button
                className="btn small"
                onClick={async () => {
                  setCopied(false);
                  const r = await shareOrCopy({ title: 'Card Vault', text: 'Track your Pokémon TCG collection', url });
                  setShareNote(r === 'shared' ? 'Shared' : r === 'copied' ? 'Copied' : null);
                }}
              >
                Share…
              </button>
            )}
          </div>
          {shareNote && <div className="suggest" style={{ marginTop: 8 }}>{shareNote}</div>}
        </section>

        <section className="share-section">
          <h3 className="dh">Invite someone to your collection</h3>
          {!cloudEnabled ? (
            <p className="muted small" style={{ marginTop: 0 }}>
              Cloud accounts aren’t enabled in this build, so collection invites aren’t available.
            </p>
          ) : !signedIn ? (
            <>
              <p className="muted small" style={{ marginTop: 0 }}>
                Sign in to create a single-use view-only invite link (expires in 14 days), and to manage who has access.
              </p>
              <button className="btn small accent" onClick={onSignIn}>Sign in / Create account</button>
            </>
          ) : !own ? (
            <p className="muted small" style={{ marginTop: 0 }}>
              You don’t have a collection you own yet, so there’s nothing to invite people into.
            </p>
          ) : (
            <>
              <p className="muted small" style={{ marginTop: 0 }}>
                Create a view-only link for <b>{own.name}</b>. Each link works once and expires in 14 days. Existing editors keep their access.
              </p>
              <InviteCreateControls onCreated={() => setInviteRefresh((n) => n + 1)} />
              <SharingAccessLists collectionId={own.id} refreshKey={inviteRefresh} showMemberRoleSelect={false} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
