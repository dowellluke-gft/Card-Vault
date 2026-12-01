-- Card Vault: accounts, synced collections and sharing.
-- Each user owns one collection (a JSON document of everything in the app) and can invite others to view or edit it.

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default 'My collection',
  data jsonb not null default '{}'::jsonb,
  -- bumped on every save; used to detect two devices saving at the same moment
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create unique index collections_one_per_owner on public.collections (owner);

create table public.collection_members (
  collection_id uuid not null references public.collections (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  email text,
  added_at timestamptz not null default now(),
  primary key (collection_id, user_id)
);
create index collection_members_user on public.collection_members (user_id);

create table public.collection_invites (
  code text primary key default replace(gen_random_uuid()::text, '-', ''),
  collection_id uuid not null references public.collections (id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz
);
create index collection_invites_collection on public.collection_invites (collection_id);

-- Access checks (security definer so policies don't recurse into each other).
create function public.cv_is_owner(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.collections c where c.id = cid and c.owner = (select auth.uid()));
$$;

create function public.cv_can_read(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.cv_is_owner(cid)
      or exists (select 1 from public.collection_members m where m.collection_id = cid and m.user_id = (select auth.uid()));
$$;

create function public.cv_can_edit(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.cv_is_owner(cid)
      or exists (select 1 from public.collection_members m
                 where m.collection_id = cid and m.user_id = (select auth.uid()) and m.role = 'editor');
$$;

alter table public.collections enable row level security;
alter table public.collection_members enable row level security;
alter table public.collection_invites enable row level security;

create policy "read own or shared collections" on public.collections
  for select to authenticated using (public.cv_can_read(id));
create policy "create your own collection" on public.collections
  for insert to authenticated with check (owner = (select auth.uid()));
create policy "owners and editors can save" on public.collections
  for update to authenticated using (public.cv_can_edit(id)) with check (public.cv_can_edit(id));
create policy "owners can delete" on public.collections
  for delete to authenticated using (owner = (select auth.uid()));

create policy "see members of collections you own, and yourself" on public.collection_members
  for select to authenticated using (user_id = (select auth.uid()) or public.cv_is_owner(collection_id));
create policy "owners remove members; members can leave" on public.collection_members
  for delete to authenticated using (user_id = (select auth.uid()) or public.cv_is_owner(collection_id));
create policy "owners change roles" on public.collection_members
  for update to authenticated using (public.cv_is_owner(collection_id)) with check (public.cv_is_owner(collection_id));

create policy "owners see their invites" on public.collection_invites
  for select to authenticated using (public.cv_is_owner(collection_id));
create policy "owners create invites" on public.collection_invites
  for insert to authenticated with check (public.cv_is_owner(collection_id) and created_by = (select auth.uid()));
create policy "owners revoke invites" on public.collection_invites
  for delete to authenticated using (public.cv_is_owner(collection_id));

-- Keep updated_at / updated_by accurate on every save.
create function public.cv_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;
create trigger collections_touch before update on public.collections
  for each row execute function public.cv_touch();

-- Accept an invite link: adds you to the collection with the invite's role. One use per link.
create function public.cv_accept_invite(invite_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  inv public.collection_invites%rowtype;
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into inv from public.collection_invites where code = invite_code for update;
  if not found then raise exception 'This invite link is not valid'; end if;
  if inv.used_at is not null and inv.used_by is distinct from me then raise exception 'This invite link has already been used'; end if;
  if inv.expires_at < now() then raise exception 'This invite link has expired'; end if;
  if public.cv_is_owner(inv.collection_id) then return inv.collection_id; end if;
  insert into public.collection_members (collection_id, user_id, role, email)
  values (inv.collection_id, me, inv.role, (select email from auth.users where id = me))
  on conflict (collection_id, user_id) do update set role = excluded.role;
  update public.collection_invites set used_by = me, used_at = now() where code = invite_code;
  return inv.collection_id;
end;
$$;
revoke execute on function public.cv_accept_invite(text) from public, anon;
grant execute on function public.cv_accept_invite(text) to authenticated;
revoke execute on function public.cv_is_owner(uuid), public.cv_can_read(uuid), public.cv_can_edit(uuid) from public, anon;
grant execute on function public.cv_is_owner(uuid), public.cv_can_read(uuid), public.cv_can_edit(uuid) to authenticated;

-- Live updates to every signed-in device that can read the collection.
alter publication supabase_realtime add table public.collections;
