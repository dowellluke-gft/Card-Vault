import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INVITE_ROLE,
  INVITE_STATUS_LABEL,
  inviteStatus,
  shortInviteCode,
  sortInvites,
} from './invites';

const NOW = Date.parse('2026-06-15T12:00:00Z');

describe('DEFAULT_INVITE_ROLE', () => {
  it('is view-only', () => {
    expect(DEFAULT_INVITE_ROLE).toBe('viewer');
  });
});

describe('inviteStatus', () => {
  it('is pending when unused and not expired', () => {
    expect(inviteStatus({ used_at: null, expires_at: '2026-06-20T00:00:00Z' }, NOW)).toBe('pending');
  });

  it('is used when used_at is set, even if expiry is in the past', () => {
    expect(inviteStatus({ used_at: '2026-06-01T00:00:00Z', expires_at: '2026-06-01T00:00:00Z' }, NOW)).toBe('used');
  });

  it('is expired when unused and past expires_at', () => {
    expect(inviteStatus({ used_at: null, expires_at: '2026-06-01T00:00:00Z' }, NOW)).toBe('expired');
  });
});

describe('sortInvites', () => {
  it('orders pending, then expired, then used', () => {
    const rows = sortInvites(
      [
        { code: 'u', role: 'viewer' as const, used_at: '2026-06-02T00:00:00Z', expires_at: '2026-06-30T00:00:00Z' },
        { code: 'e', role: 'viewer' as const, used_at: null, expires_at: '2026-06-01T00:00:00Z' },
        { code: 'p2', role: 'editor' as const, used_at: null, expires_at: '2026-06-25T00:00:00Z' },
        { code: 'p1', role: 'viewer' as const, used_at: null, expires_at: '2026-06-18T00:00:00Z' },
      ],
      NOW,
    );
    expect(rows.map((r) => r.code)).toEqual(['p1', 'p2', 'e', 'u']);
  });
});

describe('shortInviteCode / labels', () => {
  it('shortens long codes', () => {
    expect(shortInviteCode('abcdefghijklmnop')).toBe('abcdef…mnop');
  });

  it('keeps short codes intact', () => {
    expect(shortInviteCode('abc')).toBe('abc');
  });

  it('has human labels for every status', () => {
    expect(INVITE_STATUS_LABEL.pending).toBe('Pending');
    expect(INVITE_STATUS_LABEL.used).toBe('Used');
    expect(INVITE_STATUS_LABEL.expired).toBe('Expired');
  });
});
