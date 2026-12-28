-- 0038: Settle-up and Interest categories. Safe to re-run.
--   Settle-up: paying a partner back for household spend she already made. Household,
--   pot 'settle', never counted as household or monthly spending.
--   Interest: interest paid on money a partner keeps with you. Personal.

-- 1) The two categories, before Other, for every user and every new user.
do $$
declare u record; s int;
begin
  for u in select p.id from public.profiles p
            where not exists (select 1 from public.categories c where c.user_id = p.id and c.name = 'Settle-up') loop
    select sort_order into s from public.categories where user_id = u.id and name = 'Other';
    if s is null then
      select coalesce(max(sort_order), 0) + 1 into s from public.categories where user_id = u.id;
    else
      update public.categories set sort_order = sort_order + 2 where user_id = u.id and sort_order >= s;
    end if;
    insert into public.categories (user_id, name, sort_order) values (u.id, 'Settle-up', s), (u.id, 'Interest', s + 1)
      on conflict (user_id, name) do nothing;
  end loop;
end $$;

create or replace function public.seed_categories(uid uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.categories (user_id, name, sort_order)
  select uid, name, ord from unnest(array[
    'Food', 'Groceries', 'Transport', 'Shopping', 'Fashion', 'Grooming', 'Bills', 'Insurance', 'Subscription', 'Tech & AI', 'Health',
    'House', 'Giving', 'Hotels', 'Entertainment', 'Invest', 'Settle-up', 'Interest', 'Other'
  ]) with ordinality as t(name, ord)
  on conflict (user_id, name) do nothing;
$$;
revoke all on function public.seed_categories(uuid) from public, anon, authenticated;

-- 2) A household pot for settle-ups.
alter table public.transactions drop constraint if exists transactions_household_pot_check;
alter table public.transactions add constraint transactions_household_pot_check
  check (household_pot in ('allowance', 'bills', 'project', 'settle'));
alter table public.merchant_rules drop constraint if exists merchant_rules_household_pot_check;
alter table public.merchant_rules add constraint merchant_rules_household_pot_check
  check (household_pot in ('allowance', 'bills', 'project', 'settle'));
alter table public.knowledge_facts drop constraint if exists knowledge_facts_pot_check;
alter table public.knowledge_facts add constraint knowledge_facts_pot_check
  check (pot in ('allowance', 'bills', 'project', 'settle', 'parents', 'regular', 'adhoc'));

-- 3) Rows already filed under these categories follow them (none expected yet).
update public.transactions t set household_pot = 'settle'
  from public.categories c
 where c.id = t.category_id and c.name = 'Settle-up' and t.allocation = 'household' and t.household_pot is distinct from 'settle';
update public.transactions t set allocation = 'personal', household_id = null, household_pot = null
  from public.categories c
 where c.id = t.category_id and c.name = 'Interest' and t.allocation = 'household';
