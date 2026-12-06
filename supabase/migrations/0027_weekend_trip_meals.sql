-- 0027: weekend food, fun and shopping on a business trip were suggested as work.
-- Spends still waiting in Review become your own trip spends (still on the trip).
-- Mirrors OWN_ON_WEEKENDS in src/lib/pipeline/process.ts.
update public.transactions t
   set allocation = 'trip', claim_status = null
  from public.trips tr, public.categories c
 where t.status = 'pending' and t.allocation = 'work'
   and tr.id = t.trip_id and tr.kind = 'business'
   and c.id = t.category_id and c.name in ('Food', 'Groceries', 'Entertainment', 'Shopping', 'Clothes')
   and extract(isodow from t.occurred_at at time zone 'Asia/Singapore') in (6, 7);
