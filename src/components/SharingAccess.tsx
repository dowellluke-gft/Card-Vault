import { useEffect, useState } from 'react';
import {
  INVITE_ROLE_LABEL,
  INVITE_STATUS_LABEL,
  inviteStatus,
  shortInviteCode,
  sortInvites,
} from '../cloud/invites';
import {
  listSharing,
  removeMember,
  revokeInvite,
  setMemberRole,
  type Invite,
  type Member,
} from '../cloud/sync';
import { dateLabel } from '../lib/format';

/** Members + invite links for a collection the current user owns. */
export function SharingAccessLists({
  collectionId,
  refreshKey = 0,
  showMemberRoleSelect = true,
}: {
  collectionId: string;
  /** Bump after creating an invite so the list reloads. */
  refreshKey?: number;
  /** When false, member roles are shown as text only (Share panel). */
  showMemberRoleSelect?: boolean;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const reload = async () => {
    setErr(null);
    try {
      const r = await listSharing(collectionId);
      setMembers(r.members);
      setInvites(sortInvites(r.invites));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    void reload();
  }, [collectionId, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <p className="muted small">Loading sharing…</p>;
  if (err) return <div className="error-box">{err}</div>;

  const pending = invites.filter((i) => inviteStatus(i) === 'pending');

  return (
    <div className="sharing-access">
      <h3 className="dh">People with access</h3>
      {!members.length && <p className="muted small" style={{ marginTop: 0 }}>Only you so far.</p>}
      {members.map((m) => (
        <div key={m.user_id} className="check-row">
          <span style={{ flex: 1, overflowWrap: 'anywhere' }}>{m.email ?? 'Someone'}</span>
          {showMemberRoleSelect ? (
            <select
              className="select"
              value={m.role}
              aria-label={`What ${m.email ?? 'they'} can do`}
              onChange={async (e) => {
                await setMemberRole(collectionId, m.user_id, e.target.value as 'viewer' | 'editor');
                await reload();
              }}
            >
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
          ) : (
            <span className="muted small">{INVITE_ROLE_LABEL[m.role]}</span>
          )}
          <button
            type="button"
            className="btn small ghost danger"
            onClick={async () => {
              if (!window.confirm(`Remove access for ${m.email ?? 'this person'}? They will no longer see your collection.`)) return;
              await removeMember(collectionId, m.user_id);
              await reload();
            }}
          >
            Remove access
          </button>
        </div>
      ))}

      <h3 className="dh">Invite links</h3>
      {!invites.length && (
        <p className="muted small" style={{ marginTop: 0 }}>
          No invite links yet. Create one above — new links are view-only.
        </p>
      )}
      {invites.length > 0 && pending.length === 0 && (
        <p className="muted small" style={{ marginTop: 0 }}>
          No pending invites. Used and expired links are listed below.
        </p>
      )}
      {invites.map((i) => {
        const status = inviteStatus(i);
        const canRemove = status === 'pending' || status === 'expired';
        return (
          <div key={i.code} className="check-row small invite-row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="invite-row-top">
                <span className={`invite-status invite-status-${status}`}>{INVITE_STATUS_LABEL[status]}</span>
                <span className="muted">{INVITE_ROLE_LABEL[i.role]}</span>
                <code className="invite-code" title={i.code}>{shortInviteCode(i.code)}</code>
              </div>
              <div className="muted">
                {status === 'used'
                  ? `Used ${dateLabel(i.used_at!)} · expired ${dateLabel(i.expires_at)}`
                  : `Expires ${dateLabel(i.expires_at)}`}
              </div>
            </div>
            {canRemove && (
              <button
                type="button"
                className="btn small ghost danger"
                onClick={async () => {
                  if (!window.confirm('Remove this invite link? It will stop working for anyone who has not used it yet.')) return;
                  await revokeInvite(i.code);
                  await reload();
                }}
              >
                Remove
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
