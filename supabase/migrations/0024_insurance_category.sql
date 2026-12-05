-- 0024: "Insurance" category (personal or household policies). Existing spends and
-- learned rules for insurers move to it; allocation is left as it was. Safe to re-run.
insert into public.categories (user_id, name, sort_order)
select p.id, 'Insurance', 6 from public.profiles p
on conflict (user_id, name) do nothing;

create or replace function public.seed_categories(uid uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.categories (user_id, name, sort_order)
  select uid, name, ord from unnest(array[
    'Food', 'Groceries', 'Transport', 'Shopping', 'Bills', 'Insurance', 'Subscription', 'Tech & AI', 'Health',
    'House', 'Giving', 'Travel', 'Hotels', 'Clothes', 'Entertainment', 'Invest', 'Work', 'Other'
  ]) with ordinality as t(name, ord)
  on conflict (user_id, name) do nothing;
$$;
revoke all on function public.seed_categories(uuid) from public, anon, authenticated;

-- Keep in step with the Insurance rule in src/lib/pipeline/categorize.ts
create or replace function pg_temp.is_insurer(m text) returns boolean language sql immutable as $$
  select lower(coalesce(m, '')) ~ '\m(insurance|prudential|axa|singlife|ntuc income|income insurance|aia|great eastern|manulife|aviva|fwd|tokio marine|hsbc life|chubb|msig|etiqa|sompo|allianz|careshield|medishield|eldershield)\M'
$$;

update public.transactions t set category_id = c.id
  from public.categories c
 where c.user_id = t.user_id and c.name = 'Insurance'
   and t.allocation in ('personal', 'shared', 'household') and pg_temp.is_insurer(t.merchant)
   and t.category_id is distinct from c.id;

update public.merchant_rules r set category_id = c.id, updated_at = now()
  from public.categories c
 where c.user_id = r.user_id and c.name = 'Insurance' and pg_temp.is_insurer(r.merchant_key);

update public.knowledge_facts f set category = 'Insurance', updated_at = now()
 where f.subject_type in ('merchant', 'brand') and pg_temp.is_insurer(f.subject)
   and f.category is distinct from 'Insurance';
