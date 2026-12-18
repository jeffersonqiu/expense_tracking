-- One spend, two emails: a merchant receipt (Nimbus, Link, Stripe...) and the bank's card
-- alert (HSBC...). They become one row with the receipt's merchant and the bank's amount;
-- the other row stays as rejected with duplicate_of set (never deleted).
-- Mirrors findDuplicate() in src/lib/pipeline/dedupe.ts.

alter table public.transactions add column if not exists likely_duplicate_of uuid references public.transactions(id) on delete set null;

-- Merge two rows of one spend; returns the row that is kept.
-- Kept: the one you accepted, else the receipt, else b. Receipt + alert: the kept row takes
-- the receipt's merchant and the alert's amount and card.
create or replace function public.merge_duplicate(a uuid, b uuid) returns uuid
language plpgsql as $$
declare
  x public.transactions;
  y public.transactions;
  k public.transactions;
  d public.transactions;
  rc public.transactions;
  rl public.transactions;
begin
  select * into x from public.transactions where id = a;
  select * into y from public.transactions where id = b;
  if x.id is null or y.id is null or x.id = y.id or x.user_id <> y.user_id then return null; end if;
  if y.duplicate_of is not null then
    select * into y from public.transactions where id = y.duplicate_of;
    if y.id is null or y.id = x.id then return null; end if;
  end if;
  if x.source_role <> y.source_role and x.source_role in ('receipt', 'rail') and y.source_role in ('receipt', 'rail') then
    if x.source_role = 'receipt' then rc := x; rl := y; else rc := y; rl := x; end if;
  end if;
  if x.status = 'confirmed' and y.status <> 'confirmed' then k := x;
  elsif y.status = 'confirmed' and x.status <> 'confirmed' then k := y;
  elsif rc.id is not null then k := rc;
  else k := y;
  end if;
  if k.id = x.id then d := y; else d := x; end if;

  if rc.id is not null then
    update public.transactions set
      merchant_raw = coalesce(rc.merchant_raw, merchant_raw),
      merchant = coalesce(rc.merchant, merchant),
      merchant_key = coalesce(rc.merchant_key, merchant_key),
      amount = case when rl.needs_manual_amount then amount else rl.amount end,
      currency = case when rl.needs_manual_amount then currency else rl.currency end,
      fx_rate = case when rl.needs_manual_amount then fx_rate else rl.fx_rate end,
      base_currency = case when rl.needs_manual_amount then base_currency else rl.base_currency end,
      base_amount = case when rl.needs_manual_amount then base_amount else rl.base_amount end,
      needs_manual_amount = rl.needs_manual_amount and rc.needs_manual_amount,
      payment_method = coalesce(rl.payment_method, payment_method)
    where id = k.id;
  end if;
  update public.transactions set status = 'rejected', duplicate_of = k.id, likely_duplicate_of = null where id = d.id;
  update public.transactions set duplicate_of = k.id where duplicate_of = d.id;
  update public.transactions set likely_duplicate_of = null where id = k.id or likely_duplicate_of = d.id;
  return k.id;
end $$;

create or replace function pg_temp.words(k text) returns text[] language sql immutable as $$
  select coalesce(array_agg(w), '{}') from regexp_split_to_table(coalesce(k, ''), ' ') w
  where length(w) >= 5 and w !~ '^\d+$'
    and w <> all (array['singapore','store','online','payment','order','shop','services','service','company','trading','group','international','global','paynow','transfer','limited'])
$$;

create or replace function pg_temp.is_bank(addr text) returns boolean language sql immutable as $$
  select lower(coalesce(addr, '')) ~ '@([a-z0-9-]+\.)*(hsbc\.com(\.hk|\.sg)?|dbs\.com(\.sg)?|ocbc\.com|uobgroup\.com|citibank\.com\.sg|citi\.com|sc\.com|maybank\.com(\.sg)?|americanexpress\.com|aexp\.com|trustbank\.sg|cimb\.com(\.sg)?)>?\s*$'
$$;

-- Card digits from the label or, for spends, the email.
create or replace function pg_temp.last4(kind text, pm text, body text) returns text language sql immutable as $$
  select case when kind in ('spend', 'refund', 'hold') then coalesce(
    substring(pm from '(?i)\mcard\s*(?:••|ending\s+)?(\d{4})\M'),
    substring(body from 'X{4}-X{4}-X{4}-\s?(\d{4})'),
    substring(body from 'Paid on .{0,40}? with (?:[A-Za-z ]+)?- (\d{4})\M'),
    substring(body from '(?i)(?:visa|mastercard|amex)\s*[•*]{2,4}\s?(\d{4})\M'),
    substring(body from '(?i)card ending (\d{4})\M')) end
$$;

do $$
declare
  p record;
  n_bank int; n_named int; n_merged int := 0; n_flagged int := 0; n_unsure_accepted int := 0; n_before int;
begin
  select count(*) into n_before from public.transactions t join public.transactions k on k.id = t.duplicate_of
  where t.source_role <> k.source_role and t.source_role in ('receipt', 'rail') and k.source_role in ('receipt', 'rail');

  -- 1. Bank alerts the AI read (no reader at the time) are the card leg, not a receipt.
  update public.transactions t set source_role = 'rail',
    payment_method = coalesce(t.payment_method,
      case when pg_temp.last4(t.kind, null, s.body_text) is not null
        then case when s.from_address ilike '%hsbc%' then 'HSBC card ••' else 'Card ••' end || pg_temp.last4(t.kind, null, s.body_text) end)
  from public.source_emails s
  where s.id = t.source_email_id and s.parser is null and t.source_role = 'receipt' and t.kind <> 'card_payment' and pg_temp.is_bank(s.from_address);
  get diagnostics n_bank = row_count;

  -- 2. Pairs merged earlier around a waiting alert: show the receipt's merchant.
  update public.transactions k set merchant_raw = r.merchant_raw, merchant = r.merchant, merchant_key = r.merchant_key
  from public.transactions r
  where r.duplicate_of = k.id and r.source_role = 'receipt' and k.source_role = 'rail' and k.status = 'pending'
    and r.merchant is not null and k.merchant_key is distinct from r.merchant_key;
  get diagnostics n_named = row_count;

  -- 3. Confident pairs, closest first, accepted ones included.
  for p in
    with live as (
      select t.*, pg_temp.last4(t.kind, t.payment_method, s.body_text) as l4, pg_temp.words(t.merchant_key) as w
      from public.transactions t left join public.source_emails s on s.id = t.source_email_id
      where t.duplicate_of is null and t.status <> 'rejected' and t.source_role in ('receipt', 'rail')
    )
    select r.id as rid, x.id as xid
    from live r join live x on x.user_id = r.user_id and x.source_role = 'rail'
    where r.source_role = 'receipt'
      and abs(extract(epoch from x.occurred_at - r.occurred_at)) <= 3 * 3600
      and not (r.l4 is not null and x.l4 is not null and r.l4 <> x.l4)
      and (
        (r.currency = x.currency and abs(r.amount - x.amount) < 0.005)
        or (r.w && x.w and (abs(extract(epoch from x.occurred_at - r.occurred_at)) <= 3600 or r.l4 = x.l4))
      )
    order by abs(extract(epoch from x.occurred_at - r.occurred_at))
  loop
    continue when exists (select 1 from public.transactions t where t.id in (p.rid, p.xid) and (t.status = 'rejected' or t.duplicate_of is not null));
    continue when exists (select 1 from public.transactions t where t.duplicate_of = p.rid and t.source_role = 'rail');
    continue when exists (select 1 from public.transactions t where t.duplicate_of = p.xid and t.source_role = 'receipt');
    perform public.merge_duplicate(p.rid, p.xid);
    n_merged := n_merged + 1;
  end loop;

  -- 4. Same shop within two days, not sure: flag the waiting one for a one-tap merge.
  for p in
    with live as (
      select t.*, pg_temp.last4(t.kind, t.payment_method, s.body_text) as l4, pg_temp.words(t.merchant_key) as w,
        exists (select 1 from public.transactions d where d.duplicate_of = t.id and d.source_role <> t.source_role) as paired
      from public.transactions t left join public.source_emails s on s.id = t.source_email_id
      where t.duplicate_of is null and t.status <> 'rejected' and t.source_role in ('receipt', 'rail')
    )
    select r.id as rid, r.status as rs, x.id as xid, x.status as xs
    from live r join live x on x.user_id = r.user_id and x.source_role = 'rail'
    where r.source_role = 'receipt' and not r.paired and not x.paired
      and abs(extract(epoch from x.occurred_at - r.occurred_at)) <= 48 * 3600
      and not (r.l4 is not null and x.l4 is not null and r.l4 <> x.l4)
      and r.w && x.w
    order by abs(extract(epoch from x.occurred_at - r.occurred_at))
  loop
    if p.xs = 'pending' then
      update public.transactions set likely_duplicate_of = p.rid where id = p.xid and likely_duplicate_of is null;
      if found then n_flagged := n_flagged + 1; end if;
    elsif p.rs = 'pending' then
      update public.transactions set likely_duplicate_of = p.xid where id = p.rid and likely_duplicate_of is null;
      if found then n_flagged := n_flagged + 1; end if;
    else
      n_unsure_accepted := n_unsure_accepted + 1;
    end if;
  end loop;

  -- Counts only: these logs are public.
  raise notice 'receipt/alert dedupe: % already paired, % bank alerts relabelled, % renamed, % merged now, % flagged, % unsure both accepted',
    n_before, n_bank, n_named, n_merged, n_flagged, n_unsure_accepted;
end $$;
