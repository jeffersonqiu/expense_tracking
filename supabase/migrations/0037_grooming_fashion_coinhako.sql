-- 0037: Grooming and Fashion categories; Coinhako deposits are transfers. Safe to re-run.

-- 1) Two new categories, listed right after Shopping.
do $$
declare u record; s int;
begin
  for u in select p.id from public.profiles p
            where not exists (select 1 from public.categories c where c.user_id = p.id and c.name = 'Fashion') loop
    select sort_order into s from public.categories where user_id = u.id and name = 'Shopping';
    s := coalesce(s, 4);
    update public.categories set sort_order = sort_order + 2 where user_id = u.id and sort_order > s;
    insert into public.categories (user_id, name, sort_order) values (u.id, 'Fashion', s + 1), (u.id, 'Grooming', s + 2)
      on conflict (user_id, name) do nothing;
  end loop;
end $$;

create or replace function public.seed_categories(uid uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.categories (user_id, name, sort_order)
  select uid, name, ord from unnest(array[
    'Food', 'Groceries', 'Transport', 'Shopping', 'Fashion', 'Grooming', 'Bills', 'Insurance', 'Subscription', 'Tech & AI', 'Health',
    'House', 'Giving', 'Hotels', 'Entertainment', 'Invest', 'Other'
  ]) with ordinality as t(name, ord)
  on conflict (user_id, name) do nothing;
$$;
revoke all on function public.seed_categories(uuid) from public, anon, authenticated;

-- 2) One haircut paid through a payment processor, named by the owner: Grooming.
--    Matched by a hash of its email's id so no spend details are stored here. Only the
--    category changes; no merchant rule is made (the processor serves many shops).
update public.transactions t set category_id = c.id
  from public.source_emails e, public.categories c
 where t.source_email_id = e.id and md5(e.gmail_message_id) = '56d8f06b61b83f9c8b581331653b1659'
   and c.user_id = t.user_id and c.name = 'Grooming' and t.category_id is distinct from c.id;

-- 3) A bank payment into your own Coinhako account ("SBI COINHAKO TECH PL", "HAKO TECHNOLOGY PL")
--    is a transfer: neither spending nor investment. The BTC buys from the Coinhako wallet are
--    the investment and stay. Accepted rows included; nothing deleted.
--    Keep in step with topUpNote in src/lib/pipeline/topups.ts.
do $$
declare n int;
begin
  with t as (
    update public.transactions
       set kind = 'transfer', status = 'confirmed', reviewed_at = coalesce(reviewed_at, now()),
           needs_manual_amount = false, likely_duplicate_of = null,
           allocation = 'personal', category_id = null, trip_id = null, trip_bucket = null, claim_status = null,
           household_id = null, household_pot = null, giving_kind = null, adhoc_bucket_id = null, project_id = null,
           description = left(concat_ws(' · ', nullif(description, ''), 'Coinhako top-up'), 500)
     where kind in ('spend', 'investment') and source_role = 'rail' and duplicate_of is null and status <> 'rejected'
       and coalesce(merchant_key, '') ~ '\m(coinhako|hako technology|hako tech)\M'
       and coalesce(payment_method, '') !~* 'coinhako wallet'
    returning 1
  ) select count(*) into n from t;
  raise notice 'coinhako top-ups filed as transfers: %', n;
end $$;
