/** Pure helpers for invite status / labels (kept out of sync.ts so they are easy to unit-test). */

export type InviteRole = 'viewer' | 'editor';
export type InviteStatus = 'pending' | 'used' | 'expired';

export interface InviteLike {
  role: InviteRole;
  expires_at: string;
  used_at: string | null;
}

/** New invites from the app UI are always view-only. Existing editor invites in the DB still work. */
export const DEFAULT_INVITE_ROLE: InviteRole = 'viewer';

export function inviteStatus(invite: Pick<InviteLike, 'expires_at' | 'used_at'>, nowMs = Date.now()): InviteStatus {
  if (invite.used_at) return 'used';
  if (new Date(invite.expires_at).getTime() < nowMs) return 'expired';
  return 'pending';
}

export const INVITE_STATUS_LABEL: Record<InviteStatus, string> = {
  pending: 'Pending',
  used: 'Used',
  expired: 'Expired',
};

export const INVITE_ROLE_LABEL: Record<InviteRole, string> = {
  viewer: 'Can view',
  editor: 'Can edit',
};

/** Pending first, then expired, then used; within a status, soonest expiry first. */
export function sortInvites<T extends InviteLike>(invites: T[], nowMs = Date.now()): T[] {
  const rank: Record<InviteStatus, number> = { pending: 0, expired: 1, used: 2 };
  return [...invites].sort((a, b) => {
    const sa = inviteStatus(a, nowMs);
    const sb = inviteStatus(b, nowMs);
    if (sa !== sb) return rank[sa] - rank[sb];
    return new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime();
  });
}

export function shortInviteCode(code: string): string {
  if (code.length <= 10) return code;
  return `${code.slice(0, 6)}…${code.slice(-4)}`;
}
