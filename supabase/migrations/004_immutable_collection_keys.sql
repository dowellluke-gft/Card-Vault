-- Lock collections.id and collections.owner so they cannot change after insert.
-- Editors (and owners) save via UPDATE of data / version / name only. Previously,
-- the "owners and editors can save" policy allowed an authenticated editor who
-- does not already own a collection to UPDATE owner = auth.uid() and steal the
-- row (collections_one_per_owner only blocks users who already own one).

-- 1) BEFORE UPDATE trigger: reject any change to id or owner (covers SQL and API).
create or replace function public.cv_collections_immutable_keys()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'collections.id cannot be changed';
  end if;
  if new.owner is distinct from old.owner then
    raise exception 'collections.owner cannot be changed';
  end if;
  return new;
end;
$$;

drop trigger if exists collections_immutable_keys on public.collections;
create trigger collections_immutable_keys
  before update on public.collections
  for each row
  execute function public.cv_collections_immutable_keys();

-- 2) Column-level UPDATE grants: authenticated clients may only touch the fields
-- the app actually saves. (cv_touch still sets updated_at / updated_by on NEW.)
revoke update on table public.collections from authenticated;
grant update (name, data, version) on table public.collections to authenticated;

-- ---------------------------------------------------------------------------
-- Manual / SQL regression check (run as a signed-in editor, not the owner).
-- After applying this migration, an editor UPDATE that changes owner must fail;
-- a normal data/version save must still succeed.
--
-- Setup (as owner, once):
--   insert into public.collections (owner, name, data)
--   values ('<owner-uuid>', 'Regression', '{}'::jsonb)
--   returning id;
--   insert into public.collection_members (collection_id, user_id, role)
--   values ('<collection-id>', '<editor-uuid>', 'editor');
--
-- As the editor (auth.uid() = <editor-uuid>):
--   -- MUST fail (owner not in UPDATE grant + trigger):
--   update public.collections
--   set owner = auth.uid()
--   where id = '<collection-id>';
--
--   -- MUST fail (id immutable / not granted):
--   update public.collections
--   set id = gen_random_uuid()
--   where id = '<collection-id>';
--
--   -- MUST succeed (normal save path):
--   update public.collections
--   set data = '{"schema":1}'::jsonb, version = version + 1
--   where id = '<collection-id>';
--
-- Cleanup: delete the test collection (as owner) or remove the member row.
-- This migration is shipped in-repo only — apply to the live project after merge.
-- ---------------------------------------------------------------------------
