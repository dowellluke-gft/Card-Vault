import { useEffect, useState } from 'react';
import { cloudEnabled } from '../cloud/config';
import {
  clearNotice,
  createInvite,
  leaveCollection,
  listSharing,
  openCollection,
  removeMember,
  renameCollection,
  revokeInvite,
  sendPasswordReset,
  setMemberRole,
  setNewPassword,
  signIn,
  signOut,
  signUp,
  useCloud,
  type Invite,
  type Member,
} from '../cloud/sync';
import { dateLabel } from '../lib/format';
import { Modal } from './Modal';

const ROLE_LABEL = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' } as const;

/** Top-bar controls: sign in, account menu, collection switcher and sync status. */
export function AccountBar() {
  const cloud = useCloud();
  const [authOpen, setAuthOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (cloud.notice === 'join-needs-sign-in' || cloud.notice === 'recover-password') setAuthOpen(true);
  }, [cloud.notice]);
  if (!cloudEnabled) return null;

  const active = cloud.collections.find((c) => c.id === cloud.activeId);
  const statusText =
    cloud.status === 'synced' ? 'Synced' : cloud.status === 'saving' ? 'Saving…' : cloud.status === 'loading' ? 'Loading…' : cloud.status === 'offline' ? 'Offline' : cloud.status === 'error' ? 'Sync problem' : '';

  return (
    <>
      {cloud.user ? (
        <div className="account">
          {cloud.collections.length > 1 && (
            <select
              className="select collection-switch"
              aria-label="Choose collection"
              value={cloud.activeId ?? ''}
              onChange={(e) => openCollection(e.target.value)}
            >
              {cloud.collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.role !== 'owner' ? ` (${ROLE_LABEL[c.role].toLowerCase()})` : ''}
                </option>
              ))}
            </select>
          )}
          <span className={`sync-pill ${cloud.status}`} title={cloud.message ?? statusText}>
            {cloud.status === 'synced' ? '●' : cloud.status === 'offline' || cloud.status === 'error' ? '▲' : '○'} {statusText}
          </span>
          <button className="account-btn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} title={cloud.user.email}>
            {(cloud.user.email ?? '?')[0].toUpperCase()}
          </button>
          {menu && (
            <div className="account-menu card" role="menu" onMouseLeave={() => setMenu(false)}>
              <div className="small muted">Signed in as</div>
              <div style={{ fontWeight: 650, marginBottom: 8, overflowWrap: 'anywhere' }}>{cloud.user.email}</div>
              {active && (
                <div className="small" style={{ marginBottom: 8 }}>
                  Viewing <b>{active.name}</b> · {ROLE_LABEL[active.role]}
                </div>
              )}
              <button className="btn small" role="menuitem" onClick={() => { setShareOpen(true); setMenu(false); }}>
                {active?.role === 'owner' ? 'Share my collection…' : 'Sharing…'}
              </button>
              <button className="btn small ghost" role="menuitem" onClick={() => { setMenu(false); void signOut(); }}>Sign out</button>
            </div>
          )}
        </div>
      ) : (
        <button className="btn small accent" onClick={() => setAuthOpen(true)}>Sign in</button>
      )}
      {authOpen && <AuthModal onClose={() => { setAuthOpen(false); if (cloud.notice === 'join-needs-sign-in') clearNotice(); }} />}
      {shareOpen && <SharingModal onClose={() => setShareOpen(false)} />}
      <Notices />
    </>
  );
}

function Notices() {
  const { notice, message, status } = useCloud();
  const text =
    notice === 'joined'
      ? '✓ You’ve joined a shared collection. Use the switcher at the top to move between collections.'
      : notice && notice !== 'join-needs-sign-in' && notice !== 'recover-password'
        ? notice
        : status === 'offline' || status === 'error'
          ? message
          : undefined;
  if (!text) return null;
  return (
    <div className={`cloud-notice ${status === 'error' ? 'bad' : ''}`} role="status">
      <span>{text}</span>
      {notice && <button className="btn small ghost" onClick={clearNotice}>Dismiss</button>}
    </div>
  );
}

function AuthModal({ onClose }: { onClose: () => void }) {
  const cloud = useCloud();
  const recovering = cloud.notice === 'recover-password';
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; good?: boolean } | null>(null);
  useEffect(() => {
    if (cloud.user && !recovering) onClose();
  }, [cloud.user, recovering, onClose]);

  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      if (recovering) {
        await setNewPassword(password);
        setMsg({ text: 'Password updated.', good: true });
        onClose();
      } else if (mode === 'in') {
        await signIn(email.trim(), password);
      } else if (mode === 'up') {
        const r = await signUp(email.trim(), password);
        if (r === 'confirm-email') setMsg({ text: `Almost there — we emailed a confirmation link to ${email.trim()}. Open it on this device to finish.`, good: true });
      } else {
        await sendPasswordReset(email.trim());
        setMsg({ text: 'Check your email for a link to choose a new password.', good: true });
      }
    } catch (e) {
      setMsg({ text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const title = recovering ? 'Choose a new password' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create your account' : 'Reset your password';
  return (
    <Modal title={title} onClose={onClose}>
      {cloud.notice === 'join-needs-sign-in' && <div className="suggest" style={{ marginBottom: 10 }}>Sign in or create an account to join the shared collection.</div>}
      {!recovering && mode !== 'forgot' && (
        <p className="muted small" style={{ marginTop: 0 }}>
          Your collection is saved to your account and stays in sync on every device you sign in on. Anything already saved in this browser is added to your account the first time you sign in here.
        </p>
      )}
      <form className="form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {!recovering && (
          <label>
            Email
            <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
        )}
        {mode !== 'forgot' && (
          <label>
            {recovering ? 'New password' : 'Password'}
            <input
              className="input"
              type="password"
              autoComplete={mode === 'up' || recovering ? 'new-password' : 'current-password'}
              minLength={mode === 'up' || recovering ? 8 : undefined}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {(mode === 'up' || recovering) && <span className="muted small">At least 8 characters.</span>}
          </label>
        )}
        {msg && <div className={msg.good ? 'suggest' : 'error-box'}>{msg.text}</div>}
        <button className="btn primary" type="submit" disabled={busy}>{busy ? 'One moment…' : title}</button>
      </form>
      {!recovering && (
        <div className="row small" style={{ marginTop: 12, justifyContent: 'space-between' }}>
          {mode === 'in' ? (
            <>
              <button className="btn small ghost" onClick={() => { setMode('up'); setMsg(null); }}>New here? Create an account</button>
              <button className="btn small ghost" onClick={() => { setMode('forgot'); setMsg(null); }}>Forgot password?</button>
            </>
          ) : (
            <button className="btn small ghost" onClick={() => { setMode('in'); setMsg(null); }}>Back to sign in</button>
          )}
        </div>
      )}
    </Modal>
  );
}

function SharingModal({ onClose }: { onClose: () => void }) {
  const cloud = useCloud();
  const active = cloud.collections.find((c) => c.id === cloud.activeId);
  const own = cloud.collections.find((c) => c.role === 'owner');
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [role, setRole] = useState<'viewer' | 'editor'>('editor');
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState(own?.name ?? '');

  const reload = async () => {
    if (!own) return;
    const r = await listSharing(own.id);
    setMembers(r.members);
    setInvites(r.invites);
  };
  useEffect(() => {
    void reload();
  }, [own?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const viewingShared = active && active.role !== 'owner';

  return (
    <Modal title="Sharing" onClose={onClose}>
      {viewingShared && (
        <div className="inset" style={{ marginBottom: 14 }}>
          You’re viewing <b>{active!.name}</b>, shared with you ({ROLE_LABEL[active!.role].toLowerCase()}).
          <div className="row" style={{ marginTop: 8 }}>
            {own && <button className="btn small" onClick={() => openCollection(own.id)}>Go to my collection</button>}
            <button className="btn small danger" onClick={async () => { await leaveCollection(active!.id); onClose(); }}>Leave this collection</button>
          </div>
        </div>
      )}
      {own && (
        <>
          <h3 className="dh" style={{ marginTop: 0 }}>Your collection</h3>
          <form className="row" onSubmit={(e) => { e.preventDefault(); void renameCollection(own.id, name.trim() || own.name); }}>
            <input className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="Collection name" maxLength={60} />
            <button className="btn small" type="submit" disabled={!name.trim() || name.trim() === own.name}>Rename</button>
          </form>

          <h3 className="dh">Invite someone</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            Create a link and send it to them (text, email…). When they open it and sign in, your collection appears in their account. Each link works once and expires in 14 days.
          </p>
          <div className="row">
            <select className="select" value={role} onChange={(e) => setRole(e.target.value as 'viewer' | 'editor')} aria-label="What they can do">
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
            <button
              className="btn primary"
              onClick={async () => {
                setErr(null);
                setCopied(false);
                try {
                  setLink(await createInvite(role));
                  await reload();
                } catch (e) {
                  setErr((e as Error).message);
                }
              }}
            >
              Create invite link
            </button>
          </div>
          {link && (
            <div className="row" style={{ marginTop: 8 }}>
              <input className="input" style={{ flex: 1 }} readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Invite link" />
              <button
                className="btn small"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setCopied(true);
                  } catch {
                    /* select-and-copy still works */
                  }
                }}
              >
                {copied ? '✓ Copied' : 'Copy'}
              </button>
            </div>
          )}
          {err && <div className="error-box" style={{ marginTop: 8 }}>{err}</div>}

          <h3 className="dh">People with access</h3>
          {!members.length && <p className="muted small">Only you so far.</p>}
          {members.map((m) => (
            <div key={m.user_id} className="check-row">
              <span style={{ flex: 1, overflowWrap: 'anywhere' }}>{m.email ?? 'Someone'}</span>
              <select
                className="select"
                value={m.role}
                aria-label={`What ${m.email ?? 'they'} can do`}
                onChange={async (e) => {
                  await setMemberRole(own.id, m.user_id, e.target.value as 'viewer' | 'editor');
                  await reload();
                }}
              >
                <option value="editor">Can edit</option>
                <option value="viewer">Can view</option>
              </select>
              <button className="btn small ghost danger" onClick={async () => { await removeMember(own.id, m.user_id); await reload(); }}>Remove</button>
            </div>
          ))}
          {invites.length > 0 && (
            <>
              <h3 className="dh">Unused invite links</h3>
              {invites.map((i) => (
                <div key={i.code} className="check-row small">
                  <span style={{ flex: 1 }}>{ROLE_LABEL[i.role]} · expires {dateLabel(i.expires_at)}</span>
                  <button className="btn small ghost danger" onClick={async () => { await revokeInvite(i.code); await reload(); }}>Cancel link</button>
                </div>
              ))}
            </>
          )}
        </>
      )}
      <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
