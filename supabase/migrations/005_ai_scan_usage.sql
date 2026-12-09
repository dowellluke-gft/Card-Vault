-- Per-user daily AI card-identify usage (edge function identify-card).
-- Do NOT apply until the owner approves. Deploy steps: supabase/functions/identify-card/DEPLOY.md

create table if not exists public.ai_scan_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  count integer not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

create index if not exists ai_scan_usage_day on public.ai_scan_usage (day);

alter table public.ai_scan_usage enable row level security;

-- Clients may read their own usage; writes go through the edge function (service role).
drop policy if exists "read own ai scan usage" on public.ai_scan_usage;
create policy "read own ai scan usage" on public.ai_scan_usage
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.ai_scan_usage from anon;
grant select on table public.ai_scan_usage to authenticated;
-- No insert/update/delete for authenticated: only the service role in the edge function mutates rows.
revoke insert, update, delete on table public.ai_scan_usage from authenticated;
