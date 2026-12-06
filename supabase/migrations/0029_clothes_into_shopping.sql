-- 0029: Clothes folds into Shopping (one category for goods).
update public.transactions t set category_id = s.id
  from public.categories c, public.categories s
 where t.category_id = c.id and c.name = 'Clothes' and s.user_id = c.user_id and s.name = 'Shopping';
update public.merchant_rules r set category_id = s.id
  from public.categories c, public.categories s
 where r.category_id = c.id and c.name = 'Clothes' and s.user_id = c.user_id and s.name = 'Shopping';
update public.plan_lines l set source = 'personal:cat:' || s.id
  from public.categories c, public.categories s
 where l.source = 'personal:cat:' || c.id and c.name = 'Clothes' and s.user_id = c.user_id and s.name = 'Shopping';
update public.knowledge_facts set category = 'Shopping', updated_at = now() where category = 'Clothes';
update public.decision_log set final_category = 'Shopping' where final_category = 'Clothes';
delete from public.categories c where c.name = 'Clothes'
  and exists (select 1 from public.categories s where s.user_id = c.user_id and s.name = 'Shopping');

create or replace function public.seed_categories(uid uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.categories (user_id, name, sort_order)
  select uid, name, ord from unnest(array[
    'Food', 'Groceries', 'Transport', 'Shopping', 'Bills', 'Insurance', 'Subscription', 'Tech & AI', 'Health',
    'House', 'Giving', 'Hotels', 'Entertainment', 'Invest', 'Other'
  ]) with ordinality as t(name, ord)
  on conflict (user_id, name) do nothing;
$$;
revoke all on function public.seed_categories(uuid) from public, anon, authenticated;
