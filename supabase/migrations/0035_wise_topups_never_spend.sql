-- 0035: A bank payment into Wise (PayNow, transfer or card, any bank) tops up your own
-- Wise balance or a Wise jar. It is a transfer, never spending; the Wise card purchases
-- and Wise transfers to other people are the spending. Rows are never deleted.
do $$
declare n_legs int; n_emails int;
begin
  -- 1) Bank legs paying Wise still counted as spend, accepted ones included. A leg that
  --    funded a Wise transfer to someone was already folded into it ("Wise to …").
  with t as (
    update public.transactions
       set kind = 'transfer', status = 'confirmed', reviewed_at = coalesce(reviewed_at, now()),
           needs_manual_amount = false, likely_duplicate_of = null,
           allocation = 'personal', category_id = null, trip_id = null, trip_bucket = null, claim_status = null,
           household_id = null, household_pot = null, giving_kind = null, adhoc_bucket_id = null, project_id = null,
           description = left(concat_ws(' · ', nullif(description, ''), 'Wise balance top-up'), 500)
     where kind = 'spend' and source_role = 'rail' and duplicate_of is null and status <> 'rejected'
       and coalesce(merchant_key, '') ~ '\mwise\M'
       and coalesce(merchant_raw, merchant, '') !~* '^wise to '
       and coalesce(payment_method, '') !~* '^wise'
    returning 1
  ) select count(*) into n_legs from t;

  -- 2) Wise's own top-up emails (all formats) that were read as a spend: reject the row.
  with e as (
    select s.id from public.source_emails s
     where s.from_address ilike '%wise.com%'
       and (s.subject ~* '^money added' or s.subject ~* '^you[’'']ve added to your balance'
            or s.subject ~ '^[0-9][0-9,.]* ?[A-Z]{3} added to ' or s.body_text ~ 'You added [0-9][0-9,.]* ?[A-Z]{3} to ')
  ), t as (
    update public.transactions x set status = 'rejected', likely_duplicate_of = null
      from e where x.source_email_id = e.id and x.status <> 'rejected'
    returning x.id
  ), f as (
    update public.transactions y set likely_duplicate_of = null
      from t where y.likely_duplicate_of = t.id
    returning 1
  ) select count(*) into n_emails from t;

  update public.source_emails s set status = 'ignored', parser = 'wise', reason = 'balance top-up'
   where s.from_address ilike '%wise.com%' and s.status in ('transaction', 'needs_review')
     and (s.subject ~* '^money added' or s.subject ~* '^you[’'']ve added to your balance'
          or s.subject ~ '^[0-9][0-9,.]* ?[A-Z]{3} added to ' or s.body_text ~ 'You added [0-9][0-9,.]* ?[A-Z]{3} to ');

  raise notice 'wise top-ups filed as transfers: %, wise top-up emails un-counted: %', n_legs, n_emails;
end $$;
