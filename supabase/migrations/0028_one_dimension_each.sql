-- 0028: each choice answers one question.
--   Category says what it was. A trip's budget bucket (daily / transport / hotels) and a
--   household pot (allowance / bills) now follow the category instead of being picked
--   again; "Travel" overlapped Trip, Transport and Hotels and is retired.
-- Where an earlier explicit choice was more specific than the category, the category takes it.

-- 1. Travel -> Hotels (stays) or Transport (getting there).
create function pg_temp.staylike(m text) returns boolean language sql immutable as $$
  select lower(coalesce(m, '')) ~ '\m(hotel|hotels|resort|inn|suites?|hostel|airbnb|agoda|booking\.com|marriott|hilton|hyatt|accor|ibis|novotel)\M'
$$;
update public.transactions t set category_id = n.id
  from public.categories tr, public.categories n
 where t.category_id = tr.id and tr.name = 'Travel' and n.user_id = tr.user_id
   and n.name = case when t.trip_bucket = 'hotels' or pg_temp.staylike(t.merchant) then 'Hotels' else 'Transport' end;
update public.merchant_rules r set category_id = n.id
  from public.categories tr, public.categories n
 where r.category_id = tr.id and tr.name = 'Travel' and n.user_id = tr.user_id
   and n.name = case when pg_temp.staylike(r.merchant_key) then 'Hotels' else 'Transport' end;
update public.knowledge_facts set category = case when pg_temp.staylike(subject) then 'Hotels' else 'Transport' end, updated_at = now()
 where category = 'Travel';
delete from public.categories where name = 'Travel';

create or replace function public.seed_categories(uid uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.categories (user_id, name, sort_order)
  select uid, name, ord from unnest(array[
    'Food', 'Groceries', 'Transport', 'Shopping', 'Bills', 'Insurance', 'Subscription', 'Tech & AI', 'Health',
    'House', 'Giving', 'Hotels', 'Clothes', 'Entertainment', 'Invest', 'Other'
  ]) with ordinality as t(name, ord)
  on conflict (user_id, name) do nothing;
$$;
revoke all on function public.seed_categories(uuid) from public, anon, authenticated;

-- 2. Trip spends: a hotels/transport bucket on an uncategorised or "Other" spend becomes its category,
--    then every bucket follows the category.
update public.transactions t set category_id = n.id
  from public.categories n
 where t.trip_id is not null and t.trip_bucket in ('hotels', 'transport')
   and n.user_id = t.user_id and n.name = case t.trip_bucket when 'hotels' then 'Hotels' else 'Transport' end
   and (t.category_id is null or t.category_id in (select id from public.categories where name = 'Other'));
update public.transactions t
   set trip_bucket = case c.name when 'Hotels' then 'hotels' when 'Transport' then 'transport' else 'daily' end
  from public.categories c
 where t.trip_id is not null and c.id = t.category_id;
update public.transactions set trip_bucket = 'daily' where trip_id is not null and category_id is null;

-- 3. Household spends outside a project: Bills pot on an uncategorised / "Other" spend becomes Bills,
--    then the pot follows the category.
update public.transactions t set category_id = n.id
  from public.categories n
 where t.allocation = 'household' and t.household_pot = 'bills' and t.project_id is null
   and n.user_id = t.user_id and n.name = 'Bills'
   and (t.category_id is null or t.category_id in (select id from public.categories where name = 'Other'));
update public.transactions t
   set household_pot = case when c.name in ('Bills', 'Insurance') then 'bills' else 'allowance' end
  from public.categories c
 where t.allocation = 'household' and t.project_id is null and c.id = t.category_id;
update public.transactions set household_pot = 'allowance'
 where allocation = 'household' and project_id is null and category_id is null;
