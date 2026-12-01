-- Move the access-check helpers out of the public API (they're only used by the row-level security rules).
create schema if not exists private;
grant usage on schema private to authenticated;

create function private.cv_is_owner(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.collections c where c.id = cid and c.owner = (select auth.uid()));
$$;

create function private.cv_can_read(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.cv_is_owner(cid)
      or exists (select 1 from public.collection_members m where m.collection_id = cid and m.user_id = (select auth.uid()));
$$;

create function private.cv_can_edit(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.cv_is_owner(cid)
      or exists (select 1 from public.collection_members m
                 where m.collection_id = cid and m.user_id = (select auth.uid()) and m.role = 'editor');
$$;

revoke execute on function private.cv_is_owner(uuid), private.cv_can_read(uuid), private.cv_can_edit(uuid) from public, anon;
grant execute on function private.cv_is_owner(uuid), private.cv_can_read(uuid), private.cv_can_edit(uuid) to authenticated;

drop policy "read own or shared collections" on public.collections;
drop policy "owners and editors can save" on public.collections;
drop policy "see members of collections you own, and yourself" on public.collection_members;
drop policy "owners remove members; members can leave" on public.collection_members;
drop policy "owners change roles" on public.collection_members;
drop policy "owners see their invites" on public.collection_invites;
drop policy "owners create invites" on public.collection_invites;
drop policy "owners revoke invites" on public.collection_invites;

create policy "read own or shared collections" on public.collections
  for select to authenticated using (private.cv_can_read(id));
create policy "owners and editors can save" on public.collections
  for update to authenticated using (private.cv_can_edit(id)) with check (private.cv_can_edit(id));
create policy "see members of collections you own, and yourself" on public.collection_members
  for select to authenticated using (user_id = (select auth.uid()) or private.cv_is_owner(collection_id));
create policy "owners remove members; members can leave" on public.collection_members
  for delete to authenticated using (user_id = (select auth.uid()) or private.cv_is_owner(collection_id));
create policy "owners change roles" on public.collection_members
  for update to authenticated using (private.cv_is_owner(collection_id)) with check (private.cv_is_owner(collection_id));
create policy "owners see their invites" on public.collection_invites
  for select to authenticated using (private.cv_is_owner(collection_id));
create policy "owners create invites" on public.collection_invites
  for insert to authenticated with check (private.cv_is_owner(collection_id) and created_by = (select auth.uid()));
create policy "owners revoke invites" on public.collection_invites
  for delete to authenticated using (private.cv_is_owner(collection_id));

-- Accepting an invite is meant to be called by signed-in users; it now uses the private helper.
create or replace function public.cv_accept_invite(invite_code text) returns uuid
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
  if private.cv_is_owner(inv.collection_id) then return inv.collection_id; end if;
  insert into public.collection_members (collection_id, user_id, role, email)
  values (inv.collection_id, me, inv.role, (select email from auth.users where id = me))
  on conflict (collection_id, user_id) do update set role = excluded.role;
  update public.collection_invites set used_by = me, used_at = now() where code = invite_code;
  return inv.collection_id;
end;
$$;

drop function public.cv_can_read(uuid);
drop function public.cv_can_edit(uuid);
drop function public.cv_is_owner(uuid);
