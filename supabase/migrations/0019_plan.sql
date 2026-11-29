-- 0019: spending plan. Each line is a monthly amount, linked to where its spends are
-- captured (source), optionally narrowed by merchant keywords. "year" lines are
-- compared year to date. Safe to re-run.
create table if not exists public.plan_lines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  grp text not null default '' check (length(grp) <= 40),
  name text not null check (length(name) between 1 and 60),
  amount numeric(14,2) not null default 0 check (amount >= 0),
  source text not null default 'none' check (length(source) <= 80),
  period text not null default 'month' check (period in ('month', 'year')),
  keywords text check (keywords is null or length(keywords) <= 200),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists plan_lines_user on public.plan_lines (user_id, sort_order);
alter table public.plan_lines enable row level security;
drop policy if exists plan_lines_own on public.plan_lines;
create policy plan_lines_own on public.plan_lines for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.plan_lines to authenticated;
