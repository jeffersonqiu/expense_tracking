-- 0022: "Tech & AI" category for AI tools, developer tools and cloud services.
-- Existing spends and learned rules for those merchants move to it. Safe to re-run.
insert into public.categories (user_id, name, sort_order)
select p.id, 'Tech & AI', 6 from public.profiles p
on conflict (user_id, name) do nothing;

create or replace function public.seed_categories(uid uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.categories (user_id, name, sort_order)
  select uid, name, ord from unnest(array[
    'Food', 'Groceries', 'Transport', 'Shopping', 'Bills', 'Subscription', 'Tech & AI', 'Health',
    'House', 'Giving', 'Travel', 'Hotels', 'Clothes', 'Entertainment', 'Invest', 'Work', 'Other'
  ]) with ordinality as t(name, ord)
  on conflict (user_id, name) do nothing;
$$;
revoke all on function public.seed_categories(uuid) from public, anon, authenticated;

-- Keep in step with TECH_AI in src/lib/pipeline/categorize.ts
create or replace function pg_temp.is_tech_ai(m text) returns boolean language sql immutable as $$
  select lower(coalesce(m, '')) ~ '\m(openrouter|openai|chatgpt|anthropic|claude|cursor|github|vercel|supabase|perplexity|midjourney|replit|grok|xai|x\.ai|elevenlabs|runway|lovable|windsurf|codeium|copilot|hugging ?face|digitalocean|cloudflare|netlify|heroku|aws|amazon web services|google cloud|gcp|namecheap|godaddy|porkbun)\M'
$$;

update public.transactions t set category_id = c.id
  from public.categories c
 where c.user_id = t.user_id and c.name = 'Tech & AI'
   and t.allocation in ('personal', 'shared') and pg_temp.is_tech_ai(t.merchant)
   and t.category_id is distinct from c.id;

update public.merchant_rules r set category_id = c.id, updated_at = now()
  from public.categories c
 where c.user_id = r.user_id and c.name = 'Tech & AI'
   and coalesce(r.allocation, 'personal') in ('personal', 'shared') and pg_temp.is_tech_ai(r.merchant_key);

update public.knowledge_facts f set category = 'Tech & AI', updated_at = now()
 where f.subject_type in ('merchant', 'brand') and f.category = 'Subscription' and pg_temp.is_tech_ai(f.subject);
