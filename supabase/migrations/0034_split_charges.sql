-- One receipt paid in parts: Grab charges the upfront fare, then the rest when the ride ends.
-- The receipt's total is the spend; the card charges that add up to it are folded in
-- (rejected with duplicate_of, never deleted). Mirrors findSplit() in src/lib/pipeline/dedupe.ts.

create or replace function public.fold_split(keep uuid, parts uuid[]) returns int
language plpgsql as $$
declare
  k public.transactions;
  pm text;
  n int;
begin
  select * into k from public.transactions where id = keep;
  if k.id is null or k.source_role <> 'receipt' then return 0; end if;
  select max(payment_method) into pm from public.transactions
    where id = any(parts) and user_id = k.user_id and source_role = 'rail' and duplicate_of is null and status <> 'rejected';
  update public.transactions set status = 'rejected', duplicate_of = keep, likely_duplicate_of = null
    where id = any(parts) and user_id = k.user_id and source_role = 'rail' and duplicate_of is null and status <> 'rejected';
  get diagnostics n = row_count;
  if n > 0 then
    update public.transactions set payment_method = coalesce(pm, payment_method), likely_duplicate_of = null where id = keep;
  end if;
  return n;
end $$;

create or replace function pg_temp.loose(k text) returns text[] language sql immutable as $$
  select coalesce(array_agg(w), '{}') from regexp_split_to_table(coalesce(k, ''), ' ') w
  where length(w) >= 4 and w !~ '^\d+$'
    and w <> all (array['inc','llc','ltd','pte','the','com','www','co','singapore','store','online','payment','order','shop','services','service','company','trading','group','international','global','paynow','transfer','limited'])
$$;

create or replace function pg_temp.card(kind text, pm text) returns text language sql immutable as $$
  select case when kind in ('spend', 'refund', 'hold') then substring(pm from '(?i)\mcard\s*(?:••|ending\s+)?(\d{4})\M') end
$$;

do $$
declare
  p record;
  n_folded int := 0;
begin
  for p in
    with live as (
      select t.*, pg_temp.card(t.kind, t.payment_method) as l4, pg_temp.loose(t.merchant_key) as w,
        exists (select 1 from public.transactions d where d.duplicate_of = t.id and d.source_role <> t.source_role) as paired
      from public.transactions t
      where t.duplicate_of is null and t.status <> 'rejected' and t.source_role in ('receipt', 'rail')
    ),
    part as (
      select r.id as rid, x.id as xid, round(x.amount * 100)::bigint as c
      from live r join live x on x.user_id = r.user_id and x.source_role = 'rail' and not x.paired
      where r.source_role = 'receipt' and not r.paired and x.currency = r.currency and x.amount < r.amount
        and abs(extract(epoch from x.occurred_at - r.occurred_at)) <= 3 * 3600
        and not (r.l4 is not null and x.l4 is not null and r.l4 <> x.l4) and r.w && x.w
    )
    select a.rid, array[a.xid, b.xid] as parts
    from part a join part b on b.rid = a.rid and b.xid > a.xid
    join public.transactions r on r.id = a.rid
    where a.c + b.c = round(r.amount * 100)::bigint
    union all
    select a.rid, array[a.xid, b.xid, c.xid]
    from part a join part b on b.rid = a.rid and b.xid > a.xid join part c on c.rid = a.rid and c.xid > b.xid
    join public.transactions r on r.id = a.rid
    where a.c + b.c + c.c = round(r.amount * 100)::bigint
  loop
    continue when exists (select 1 from public.transactions t where t.id = p.rid and (t.status = 'rejected' or t.duplicate_of is not null));
    continue when exists (select 1 from public.transactions t where t.id = any(p.parts) and (t.status = 'rejected' or t.duplicate_of is not null));
    if public.fold_split(p.rid, p.parts) > 0 then n_folded := n_folded + 1; end if;
  end loop;
  raise notice 'receipts paid in parts folded: %', n_folded;
end $$;
