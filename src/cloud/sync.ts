// Accounts, live sync and sharing (Supabase). Signed out, Card Vault works exactly as before on this device.
import { useSyncExternalStore } from 'react';
import { createClient, type RealtimeChannel, type SupabaseClient, type User } from '@supabase/supabase-js';
import { cloudEnabled, SUPABASE_KEY, SUPABASE_URL } from './config';
import { mergeForSync, isEmptyCollection } from './merge';
import { appUrl } from '../lib/share';
import { mergeCollections } from '../store/backup';
import { LocalStorageAdapter, normalize, type PersistenceAdapter } from '../store/persistence';
import { applyRemote, getState, onLocalChange, setReadOnly, switchCollection } from '../store/collection';
import type { CollectionState } from '../store/types';

export type Role = 'owner' | 'editor' | 'viewer';
export interface CloudCollection {
  id: string;
  name: string;
  owner: string;
  role: Role;
}
export type SyncStatus = 'off' | 'signed-out' | 'loading' | 'synced' | 'saving' | 'offline' | 'error';

interface CloudState {
  user: User | null;
  collections: CloudCollection[];
  activeId: string | null;
  status: SyncStatus;
  message?: string;
  notice?: string;
}

let cs: CloudState = { user: null, collections: [], activeId: null, status: cloudEnabled ? 'signed-out' : 'off' };
const listeners = new Set<() => void>();
const set = (patch: Partial<CloudState>) => {
  cs = { ...cs, ...patch };
  listeners.forEach((l) => l());
};

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    });
  }
  return client;
}

/** Offline copy of a cloud collection on this device (so it opens instantly and survives losing connection). */
class CloudCacheAdapter implements PersistenceAdapter {
  readonly name = 'your account';
  constructor(private id: string) {}
  async load() {
    try {
      const raw = localStorage.getItem(`cardvault:cloud:${this.id}`);
      return raw ? normalize(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }
  async save(s: CollectionState) {
    try {
      localStorage.setItem(`cardvault:cloud:${this.id}`, JSON.stringify(s));
    } catch {
      /* the cloud copy is the source of truth; a full device cache isn't fatal */
    }
  }
}

// ---------- opening a collection & live updates ----------

let knownVersion = 0;
let channel: RealtimeChannel | null = null;
let dirty = false;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let pushing: Promise<void> | null = null;

onLocalChange(() => {
  if (!cs.activeId) return;
  dirty = true;
  if (cs.status !== 'offline') set({ status: 'saving' });
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void push(), 800);
});

async function push(): Promise<void> {
  if (!cs.activeId || !dirty) return;
  if (pushing) {
    await pushing;
    return push();
  }
  pushing = (async () => {
    const id = cs.activeId!;
    for (let attempt = 0; attempt < 4; attempt++) {
      const snapshot = getState();
      dirty = false;
      const { data, error } = await supabase()
        .from('collections')
        .update({ data: snapshot, version: knownVersion + 1 })
        .eq('id', id)
        .eq('version', knownVersion)
        .select('version');
      if (error) {
        dirty = true;
        set({ status: 'offline', message: 'Offline — your changes are saved on this device and will sync when you’re back online.' });
        return;
      }
      if (data && data.length) {
        knownVersion = data[0].version;
        set({ status: dirty ? 'saving' : 'synced', message: undefined });
        return;
      }
      // Someone else saved first: combine their version with ours and try again.
      const latest = await fetchCollection(id);
      if (!latest) {
        dirty = true;
        set({ status: 'offline', message: 'Offline — your changes are saved on this device and will sync when you’re back online.' });
        return;
      }
      knownVersion = latest.version;
      applyRemote(mergeForSync(getState(), latest.data));
      dirty = true;
    }
  })();
  try {
    await pushing;
  } finally {
    pushing = null;
  }
  if (dirty && cs.status !== 'offline') void push();
}

async function fetchCollection(id: string): Promise<{ data: CollectionState; version: number } | null> {
  const { data, error } = await supabase().from('collections').select('data, version').eq('id', id).maybeSingle();
  if (error || !data) return null;
  return { data: normalize(data.data), version: data.version };
}

function onRemoteRow(row: { id: string; version: number; data: unknown }) {
  if (row.id !== cs.activeId || row.version <= knownVersion) return;
  knownVersion = row.version;
  const remote = normalize(row.data);
  // While a save is still on its way (or not sent yet), combine — never replace — so no edit is lost.
  if (dirty || pushing) {
    applyRemote(mergeForSync(getState(), remote));
    dirty = true;
    void push();
  } else {
    applyRemote(remote);
  }
  set({ status: 'synced' });
}

async function checkForNewer() {
  const id = cs.activeId;
  if (!id || !cs.user || pushing) return;
  const { data } = await supabase().from('collections').select('version').eq('id', id).maybeSingle();
  if (!data || data.version <= knownVersion) return;
  const latest = await fetchCollection(id);
  if (latest) onRemoteRow({ id, version: latest.version, data: latest.data });
}

export async function openCollection(id: string) {
  set({ status: 'loading', activeId: id });
  try {
    localStorage.setItem('cardvault:active', id);
  } catch {
    /* ignore */
  }
  if (channel) await supabase().removeChannel(channel);
  const cache = new CloudCacheAdapter(id);
  const cached = await cache.load();
  const remote = await fetchCollection(id);
  const role = cs.collections.find((c) => c.id === id)?.role ?? 'viewer';
  setReadOnly(role === 'viewer', () => set({ notice: 'This collection is shared with you as view-only.' }));
  if (!remote) {
    await switchCollection(cache, cached ?? undefined);
    set({ status: 'offline', message: 'Couldn’t reach your account — showing the copy saved on this device.' });
  } else {
    knownVersion = remote.version;
    // Edits made offline on this device are combined with the latest from your account.
    const startState = cached && cached.updatedAt > remote.data.updatedAt && role !== 'viewer' ? mergeForSync(cached, remote.data) : remote.data;
    dirty = startState !== remote.data;
    await switchCollection(cache, startState);
    set({ status: dirty ? 'saving' : 'synced', message: undefined });
    if (dirty) void push();
  }
  // Make sure the live connection carries your sign-in (otherwise the server sends it nothing).
  const { data: auth } = await supabase().auth.getSession();
  if (auth.session) supabase().realtime.setAuth(auth.session.access_token);
  channel = supabase()
    .channel(`collection-${id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'collections', filter: `id=eq.${id}` }, (payload) =>
      onRemoteRow(payload.new as { id: string; version: number; data: unknown }),
    )
    .subscribe();
}

// ---------- signing in & your collections ----------

async function loadCollections(user: User): Promise<CloudCollection[]> {
  const db = supabase();
  const [{ data: rows }, { data: memberships }] = await Promise.all([
    db.from('collections').select('id, name, owner').order('updated_at', { ascending: false }),
    db.from('collection_members').select('collection_id, role').eq('user_id', user.id),
  ]);
  const roleOf = new Map((memberships ?? []).map((m) => [m.collection_id as string, m.role as Role]));
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    owner: r.owner as string,
    role: r.owner === user.id ? 'owner' : (roleOf.get(r.id as string) ?? 'viewer'),
  }));
}

let signingInAs: string | null = null;
async function afterSignIn(user: User) {
  if (signingInAs === user.id || (cs.user?.id === user.id && cs.activeId)) return;
  signingInAs = user.id;
  try {
    await doSignIn(user);
  } finally {
    signingInAs = null;
  }
}

async function doSignIn(user: User) {
  set({ user, status: 'loading' });
  let list = await loadCollections(user);
  if (!list.some((c) => c.role === 'owner')) {
    // First sign-in anywhere: your account starts with what's already on this device.
    const deviceData = (await new LocalStorageAdapter().load()) ?? getState();
    const name = `${(user.email ?? 'My').split('@')[0]}'s collection`;
    const { error } = await supabase().from('collections').insert({ name, data: deviceData });
    if (error) {
      set({ status: 'error', message: `Couldn’t create your collection: ${error.message}` });
      return;
    }
    try {
      localStorage.setItem(`cardvault:merged:${user.id}`, '1');
    } catch {
      /* ignore */
    }
    list = await loadCollections(user);
  } else if (!localStorage.getItem(`cardvault:merged:${user.id}`)) {
    // First sign-in on this device: add anything saved here (before you had an account) to your collection.
    const deviceData = await new LocalStorageAdapter().load();
    const own = list.find((c) => c.role === 'owner')!;
    if (deviceData && !isEmptyCollection(deviceData)) {
      const remote = await fetchCollection(own.id);
      if (remote) {
        // Add both together (every card marked on either side stays marked) rather than picking one version.
        const merged = mergeCollections(remote.data, deviceData);
        await supabase().from('collections').update({ data: merged, version: remote.version + 1 }).eq('id', own.id).eq('version', remote.version);
      }
    }
    try {
      localStorage.setItem(`cardvault:merged:${user.id}`, '1');
    } catch {
      /* ignore */
    }
  }
  set({ collections: list });
  const pending = sessionStorage.getItem('cardvault:join');
  if (pending) {
    sessionStorage.removeItem('cardvault:join');
    await acceptInvite(pending);
    return;
  }
  const remembered = localStorage.getItem('cardvault:active');
  const active = list.find((c) => c.id === remembered) ?? list.find((c) => c.role === 'owner') ?? list[0];
  if (active) await openCollection(active.id);
}

export async function initCloud() {
  if (!cloudEnabled) return;
  const db = supabase();
  db.auth.onAuthStateChange((event, session) => {
    // Run outside the auth callback (Supabase calls made inside it can stall).
    setTimeout(() => {
      if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session?.user) void afterSignIn(session.user);
      if (event === 'SIGNED_OUT') void afterSignOut();
      if (event === 'PASSWORD_RECOVERY') set({ notice: 'recover-password' });
    }, 0);
  });
  window.addEventListener('online', () => {
    if (dirty) void push();
    void checkForNewer();
  });
  setInterval(() => dirty && cs.status === 'offline' && void push(), 30000);
  // Safety net in case a live message is ever missed: check for a newer version now and then,
  // and whenever you come back to the app.
  setInterval(() => void checkForNewer(), 15000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void checkForNewer());
}

async function afterSignOut() {
  if (channel) await supabase().removeChannel(channel);
  channel = null;
  knownVersion = 0;
  dirty = false;
  setReadOnly(false);
  set({ user: null, collections: [], activeId: null, status: 'signed-out', message: undefined });
  await switchCollection(new LocalStorageAdapter());
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase().auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
}

export async function signUp(email: string, password: string): Promise<'signed-in' | 'confirm-email'> {
  const { data, error } = await supabase().auth.signUp({ email, password, options: { emailRedirectTo: appUrl() } });
  if (error) throw new Error(error.message);
  return data.session ? 'signed-in' : 'confirm-email';
}

export async function sendPasswordReset(email: string) {
  const { error } = await supabase().auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
  if (error) throw new Error(error.message);
}

export async function setNewPassword(password: string) {
  const { error } = await supabase().auth.updateUser({ password });
  if (error) throw new Error(error.message);
  set({ notice: undefined });
}

export async function signOut() {
  if (dirty) await push();
  await supabase().auth.signOut();
}

// ---------- sharing ----------

export async function renameCollection(id: string, name: string) {
  const { error } = await supabase().from('collections').update({ name }).eq('id', id);
  if (error) throw new Error(error.message);
  set({ collections: cs.collections.map((c) => (c.id === id ? { ...c, name } : c)) });
}

/** Creates a single-use invite. UI path is always view-only; existing editor invites in the DB still accept. */
export async function createInvite(role: 'viewer' | 'editor' = 'viewer'): Promise<string> {
  const own = cs.collections.find((c) => c.role === 'owner');
  if (!own) throw new Error('Sign in first');
  // App UI only offers view access; force viewer so callers cannot accidentally create editor invites.
  const inviteRole = role === 'editor' ? 'viewer' : role;
  const { data, error } = await supabase()
    .from('collection_invites')
    .insert({ collection_id: own.id, role: inviteRole })
    .select('code')
    .single();
  if (error) throw new Error(error.message);
  return `${appUrl()}#/join/${data.code}`;
}

export interface Member {
  user_id: string;
  email: string | null;
  role: 'viewer' | 'editor';
}
export interface Invite {
  code: string;
  role: 'viewer' | 'editor';
  expires_at: string;
  used_at: string | null;
}

export async function listSharing(collectionId: string): Promise<{ members: Member[]; invites: Invite[] }> {
  const db = supabase();
  const [{ data: members, error: membersErr }, { data: invites, error: invitesErr }] = await Promise.all([
    db.from('collection_members').select('user_id, email, role').eq('collection_id', collectionId),
    // Owners need pending + used + expired so they can manage and see status.
    db.from('collection_invites').select('code, role, expires_at, used_at').eq('collection_id', collectionId),
  ]);
  if (membersErr) throw new Error(membersErr.message);
  if (invitesErr) throw new Error(invitesErr.message);
  return { members: (members ?? []) as Member[], invites: (invites ?? []) as Invite[] };
}

export async function setMemberRole(collectionId: string, userId: string, role: 'viewer' | 'editor') {
  const { error } = await supabase().from('collection_members').update({ role }).eq('collection_id', collectionId).eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function removeMember(collectionId: string, userId: string) {
  const { error } = await supabase().from('collection_members').delete().eq('collection_id', collectionId).eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function revokeInvite(code: string) {
  const { error } = await supabase().from('collection_invites').delete().eq('code', code);
  if (error) throw new Error(error.message);
}

export async function leaveCollection(collectionId: string) {
  if (!cs.user) return;
  await removeMember(collectionId, cs.user.id);
  const list = await loadCollections(cs.user);
  set({ collections: list });
  const own = list.find((c) => c.role === 'owner');
  if (own) await openCollection(own.id);
}

/** Open an invite link. Signed out: remembered until you sign in. */
export async function acceptInvite(code: string): Promise<void> {
  if (!cs.user) {
    sessionStorage.setItem('cardvault:join', code);
    set({ notice: 'join-needs-sign-in' });
    return;
  }
  const { data, error } = await supabase().rpc('cv_accept_invite', { invite_code: code });
  if (error) {
    set({ notice: `Couldn’t join: ${error.message}` });
    return;
  }
  const list = await loadCollections(cs.user);
  set({ collections: list, notice: 'joined' });
  await openCollection(data as string);
}

export function clearNotice() {
  set({ notice: undefined });
}

export function useCloud(): CloudState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => cs,
  );
}
