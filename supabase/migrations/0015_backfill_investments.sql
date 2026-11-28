-- 0015: apply the Investment allocation to older entries too: anything paid to
-- Coinhako that was filed as personal spending (accepted or waiting). Safe to re-run.
update public.transactions t
   set allocation = 'investment', kind = 'investment',
       category_id = coalesce((select c.id from public.categories c where c.user_id = t.user_id and c.name = 'Invest'), t.category_id)
 where t.allocation in ('personal', 'shared') and t.trip_id is null
   and t.kind in ('spend', 'investment')
   and (coalesce(t.merchant_key, '') ilike '%coinhako%' or coalesce(t.merchant_raw, '') ilike '%coinhako%');
