-- A pending shop receipt and a card/bank alert from the same shop within the hour are one
-- spend even when the amounts differ (the receipt misread the total). Keep the alert.
-- Mirrors sameMerchant() in src/lib/pipeline/dedupe.ts.
create function pg_temp.words(k text) returns text[] language sql immutable as $$
  select coalesce(array_agg(w), '{}') from regexp_split_to_table(coalesce(k, ''), ' ') w
  where length(w) >= 5 and w !~ '^\d+$'
    and w <> all (array['singapore','store','online','payment','order','shop','services','service','company','trading','group','international','global','paynow','transfer','limited'])
$$;

with pairs as (
  select distinct on (r.id) r.id as receipt_id, x.id as rail_id
  from public.transactions r
  join public.transactions x
    on x.user_id = r.user_id and x.source_role = 'rail' and x.status <> 'rejected' and x.duplicate_of is null
   and abs(extract(epoch from x.occurred_at - r.occurred_at)) <= 3600
   and pg_temp.words(x.merchant_key) && pg_temp.words(r.merchant_key)
  where r.source_role = 'receipt' and r.status = 'pending' and r.duplicate_of is null
    and not exists (select 1 from public.transactions d where d.duplicate_of in (r.id, x.id))
  order by r.id, abs(extract(epoch from x.occurred_at - r.occurred_at))
)
update public.transactions t set status = 'rejected', duplicate_of = p.rail_id
from pairs p where t.id = p.receipt_id;
