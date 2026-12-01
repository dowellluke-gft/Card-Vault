-- Newer Supabase projects don't grant table access to signed-in users automatically. Grant only what the app
-- uses; row-level security (001/002) still limits each person to their own and shared collections.
grant select, insert, update, delete on table public.collections to authenticated;
grant select, update, delete on table public.collection_members to authenticated;
grant select, insert, delete on table public.collection_invites to authenticated;
