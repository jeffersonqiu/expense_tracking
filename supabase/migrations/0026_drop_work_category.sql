-- 0026: "Work" is an allocation (who pays), not a category (what it was). Drop the
-- category; its spends get a real category from the merchant, else Other.
create or replace function public.seed_categories(uid uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.categories (user_id, name, sort_order)
  select uid, name, ord from unnest(array[
    'Food', 'Groceries', 'Transport', 'Shopping', 'Bills', 'Insurance', 'Subscription', 'Tech & AI', 'Health',
    'House', 'Giving', 'Travel', 'Hotels', 'Clothes', 'Entertainment', 'Invest', 'Other'
  ]) with ordinality as t(name, ord)
  on conflict (user_id, name) do nothing;
$$;
revoke all on function public.seed_categories(uuid) from public, anon, authenticated;

create function pg_temp.recat(m text) returns text language sql immutable as $$
  select case
    when lower(coalesce(m, '')) ~ '\m(grab|gojek|tada|ryde|comfort|cdg|zig|taxi|bluebird|blue bird|maxim|mrt|smrt|bus|train|kcic|whoosh|parking|petrol|shell|esso|caltex|spc|ez ?link|simplygo)\M' then 'Transport'
    when lower(coalesce(m, '')) ~ '\m(openrouter|openai|chatgpt|anthropic|claude|cursor|github|vercel|supabase|perplexity|grok|xai|google cloud|aws|cloudflare)\M' then 'Tech & AI'
    when lower(coalesce(m, '')) ~ '\m(hotel|hotels|resort|inn|suites|airbnb|agoda)\M' then 'Hotels'
    when lower(coalesce(m, '')) ~ '\m(kitchen|cafe|coffee|kopi|restaurant|food|eat|eatery|bistro|bakery|noodle|ramen|sushi|bar|grill|pizza|burger|starbucks|mcdonald|kfc|grabfood|foodpanda|warung|bakso|sate|nasi|lab)\M' then 'Food'
    else 'Other'
  end
$$;

update public.transactions t set category_id = n.id
  from public.categories w, public.categories n
 where t.category_id = w.id and w.name = 'Work'
   and n.user_id = w.user_id and n.name = pg_temp.recat(t.merchant);

update public.merchant_rules r set category_id = n.id
  from public.categories w, public.categories n
 where r.category_id = w.id and w.name = 'Work'
   and n.user_id = w.user_id and n.name = pg_temp.recat(r.merchant_key);

update public.knowledge_facts set category = null, updated_at = now() where category = 'Work';
update public.decision_log set final_category = null where final_category = 'Work';

delete from public.categories where name = 'Work';
