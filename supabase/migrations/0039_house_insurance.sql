-- 0039: House insurance category; one policy auto-filed to it. Safe to re-run.
--   House insurance is household, in the Bills pot: outside the partner's allowance,
--   still counted in monthly spending.

-- 1) The category, right after Insurance.
do $$
declare u record; s int;
begin
  for u in select p.id from public.profiles p
            where not exists (select 1 from public.categories c where c.user_id = p.id and c.name = 'House insurance') loop
    select sort_order into s from public.categories where user_id = u.id and name = 'Insurance';
    if s is null then
      select coalesce(max(sort_order), 0) into s from public.categories where user_id = u.id;
    end if;
    update public.categories set sort_order = sort_order + 1 where user_id = u.id and sort_order > s;
    insert into public.categories (user_id, name, sort_order) values (u.id, 'House insurance', s + 1)
      on conflict (user_id, name) do nothing;
  end loop;
end $$;

create or replace function public.seed_categories(uid uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.categories (user_id, name, sort_order)
  select uid, name, ord from unnest(array[
    'Food', 'Groceries', 'Transport', 'Shopping', 'Fashion', 'Grooming', 'Bills', 'Insurance', 'House insurance',
    'Subscription', 'Tech & AI', 'Health', 'House', 'Giving', 'Hotels', 'Entertainment', 'Invest', 'Settle-up', 'Interest', 'Other'
  ]) with ordinality as t(name, ord)
  on conflict (user_id, name) do nothing;
$$;
revoke all on function public.seed_categories(uuid) from public, anon, authenticated;

-- 2) The owner's home insurance policy, named by them. Its merchant key is matched by hash so
--    the policy number stays out of this public repo; the rule itself lives in the database.
do $$
declare n_rules int; n_rows int;
begin
  insert into public.merchant_rules (user_id, merchant_key, category_id, allocation, auto_accept, updated_at)
  select distinct t.user_id, t.merchant_key, c.id, 'household', true, now()
    from public.transactions t join public.categories c on c.user_id = t.user_id and c.name = 'House insurance'
   where md5(t.merchant_key) = 'd458d53b7fc4b6c22aae38a0ffecc318'
  on conflict (user_id, merchant_key) do update set category_id = excluded.category_id, allocation = 'household', auto_accept = true, updated_at = now();
  get diagnostics n_rules = row_count;

  with h as (
    select p.id as user_id, coalesce(
      (select id from public.households where owner_id = p.id limit 1),
      (select household_id from public.household_members where user_id = p.id limit 1)) as household_id
    from public.profiles p
  ), moved as (
    update public.transactions t
       set category_id = c.id, allocation = 'household', household_id = h.household_id, household_pot = 'bills',
           trip_id = null, trip_bucket = null, claim_status = null, giving_kind = null, adhoc_bucket_id = null, project_id = null,
           status = case when t.status = 'pending' then 'confirmed' else t.status end,
           reviewed_at = coalesce(t.reviewed_at, now())
      from public.categories c, h
     where md5(t.merchant_key) = 'd458d53b7fc4b6c22aae38a0ffecc318' and t.kind = 'spend' and t.status <> 'rejected'
       and c.user_id = t.user_id and c.name = 'House insurance' and h.user_id = t.user_id and h.household_id is not null
    returning 1
  ) select count(*) into n_rows from moved;
  raise notice 'house insurance: % rules, % rows', n_rules, n_rows;
end $$;
