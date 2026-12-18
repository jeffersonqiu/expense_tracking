-- A request to pay is not spend, and a shop's receipt for a bank transfer can come days later.
-- 1. merge_duplicate: the kept row also takes the bank's date (when the money moved).
-- 2. Rows read from invoices / payment requests are set aside (rejected, never deleted).
-- 3. Receipt + bank payment, same amount and currency, same payee, within 7 days: merged.
-- Mirrors isPaymentRequest() in src/lib/pipeline/text.ts and findDuplicate() in dedupe.ts.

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
      payment_method = coalesce(rl.payment_method, payment_method),
      occurred_at = rl.occurred_at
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

create or replace function pg_temp.is_request(subject text, body text) returns boolean language sql immutable as $$
  select coalesce(subject, '') ~* '\m(invoice|payment request|request for payment|request to pay)\M'
    and not (coalesce(subject, '') || ' ' || left(coalesce(body, ''), 4000)) ~* '(receipt for your payment|payment (received|successful|confirmed)|thank you for your payment|received your payment|has been paid|amount paid|paid on|paid in full)'
    and (coalesce(subject, '') || ' ' || left(coalesce(body, ''), 4000)) ~* '(amount outstanding|outstanding of|amount due|balance due|is due on|due date|due \d{1,2} \w{3}|payment due|pay (now|online)|view (full )?invoice and pay)'
$$;

do $$
declare
  p record;
  n_requests int; n_merged int := 0;
begin
  update public.transactions t set status = 'rejected', likely_duplicate_of = null
  from public.source_emails s
  where s.id = t.source_email_id and t.status <> 'rejected' and t.source_role <> 'manual'
    and (s.parser is null or s.parser = 'xero') and pg_temp.is_request(s.subject, s.body_text);
  get diagnostics n_requests = row_count;
  update public.source_emails s set status = 'ignored', reason = 'payment request'
  where s.status = 'transaction' and (s.parser is null or s.parser = 'xero') and pg_temp.is_request(s.subject, s.body_text);

  for p in
    with live as (
      select t.*, pg_temp.last4(t.kind, t.payment_method, s.body_text) as l4, pg_temp.words(t.merchant_key) as w
      from public.transactions t left join public.source_emails s on s.id = t.source_email_id
      where t.duplicate_of is null and t.status <> 'rejected' and t.source_role in ('receipt', 'rail')
    )
    select r.id as rid, x.id as xid
    from live r join live x on x.user_id = r.user_id and x.source_role = 'rail'
    where r.source_role = 'receipt'
      and abs(extract(epoch from x.occurred_at - r.occurred_at)) <= 7 * 86400
      and r.currency = x.currency and abs(r.amount - x.amount) < 0.005
      and r.w && x.w
      and not (r.l4 is not null and x.l4 is not null and r.l4 <> x.l4)
    order by abs(extract(epoch from x.occurred_at - r.occurred_at))
  loop
    continue when exists (select 1 from public.transactions t where t.id in (p.rid, p.xid) and (t.status = 'rejected' or t.duplicate_of is not null));
    continue when exists (select 1 from public.transactions t where t.duplicate_of = p.rid and t.source_role = 'rail');
    continue when exists (select 1 from public.transactions t where t.duplicate_of = p.xid and t.source_role = 'receipt');
    perform public.merge_duplicate(p.rid, p.xid);
    n_merged := n_merged + 1;
  end loop;

  raise notice 'payment requests set aside: %, receipt + transfer merged: %', n_requests, n_merged;
end $$;
