-- 0036: "Possible duplicate" needs more than a shared word. A shared city ("milano") or a
-- generic word is not a shop name, and the amounts must fit one spend: different currencies
-- (FX), or the same currency within 5%. Clears flags that fail this; rows are not changed otherwise.
create or replace function pg_temp.words(k text) returns text[] language sql immutable as $$
  select coalesce(array_agg(w), '{}') from unnest(string_to_array(coalesce(k, ''), ' ')) w
  where length(w) >= 5 and w !~ '^[0-9]+$' and w <> all (array['singapore', 'store', 'online', 'payment', 'order', 'shop', 'services', 'service', 'company', 'trading', 'group', 'international', 'global', 'paynow', 'transfer', 'limited', 'private', 'enterprise', 'enterprises', 'holdings', 'restaurant', 'ristorante', 'trattoria', 'pizzeria', 'coffee', 'bakery', 'pharmacy', 'pharmacie', 'farmacia', 'supermarket', 'supermercato', 'market', 'outlet', 'branch', 'express', 'centre', 'center', 'central', 'plaza', 'airport', 'station', 'milano', 'milan', 'firenze', 'florence', 'venezia', 'venice', 'napoli', 'naples', 'torino', 'turin', 'bologna', 'verona', 'italia', 'italy', 'paris', 'france', 'london', 'europe', 'tokyo', 'osaka', 'kyoto', 'japan', 'seoul', 'korea', 'bangkok', 'thailand', 'phuket', 'jakarta', 'indonesia', 'surabaya', 'bandung', 'malaysia', 'kuala', 'lumpur', 'penang', 'johor', 'dubai', 'sydney', 'melbourne', 'australia', 'hongkong', 'china', 'shanghai', 'beijing', 'taipei', 'taiwan', 'vietnam', 'hanoi', 'manila'])
$$;

do $$
declare n int;
begin
  with bad as (
    select t.id from public.transactions t join public.transactions o on o.id = t.likely_duplicate_of
     where not (pg_temp.words(t.merchant_key) && pg_temp.words(o.merchant_key)
                and (t.currency <> o.currency or abs(t.amount - o.amount) <= 0.05 * greatest(t.amount, o.amount)))
  ), u as (
    update public.transactions t set likely_duplicate_of = null from bad where t.id = bad.id returning 1
  ) select count(*) into n from u;
  raise notice 'possible-duplicate flags cleared: %', n;
end $$;
