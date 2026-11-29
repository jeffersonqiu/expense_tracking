-- 0018: "Ad hoc" allocation for irregular, one-off costs reviewed yearly, grouped in
-- buckets (e.g. Home & renovation, Other) with optional yearly budgets. Safe to re-run.
create table if not exists public.adhoc_buckets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  yearly_budget numeric(14,2) check (yearly_budget is null or yearly_budget >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table public.adhoc_buckets enable row level security;
drop policy if exists adhoc_buckets_own on public.adhoc_buckets;
create policy adhoc_buckets_own on public.adhoc_buckets for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

insert into public.adhoc_buckets (user_id, name, sort_order)
select p.id, b.name, b.ord from public.profiles p
cross join (values ('Home & renovation', 1), ('Other', 2)) as b(name, ord)
on conflict (user_id, name) do nothing;

alter table public.transactions add column if not exists adhoc_bucket_id uuid references public.adhoc_buckets(id) on delete set null;
alter table public.transactions drop constraint if exists transactions_adhoc_bucket_check;
alter table public.transactions add constraint transactions_adhoc_bucket_check
  check (adhoc_bucket_id is null or allocation = 'adhoc');

alter table public.transactions drop constraint if exists transactions_allocation_check;
alter table public.transactions add constraint transactions_allocation_check
  check (allocation in ('personal', 'work', 'shared', 'household', 'trip', 'giving', 'investment', 'adhoc'));
alter table public.knowledge_facts drop constraint if exists knowledge_facts_allocation_check;
alter table public.knowledge_facts add constraint knowledge_facts_allocation_check
  check (allocation in ('personal', 'work', 'shared', 'household', 'trip', 'giving', 'investment', 'adhoc'));

-- A spend can only go in your own bucket.
create or replace function public.check_adhoc_bucket_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.adhoc_bucket_id is not null and not exists (
    select 1 from public.adhoc_buckets b where b.id = new.adhoc_bucket_id and b.user_id = new.user_id) then
    raise exception 'bucket belongs to another user';
  end if;
  return new;
end;
$$;
drop trigger if exists transactions_adhoc_bucket_owner on public.transactions;
create trigger transactions_adhoc_bucket_owner before insert or update of adhoc_bucket_id on public.transactions
  for each row execute function public.check_adhoc_bucket_owner();
