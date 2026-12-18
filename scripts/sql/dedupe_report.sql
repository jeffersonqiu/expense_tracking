-- Receipt/alert dedupe counts. Counts only: the Actions log is public.
with pair as (
  select d.id, d.source_role as drole, k.source_role as krole, d.reviewed_at, se.parser as dparser, k.status as kstatus,
    lower(se.from_address) ~ '(hsbc|dbs|ocbc|uobgroup|citi|sc\.com|maybank|americanexpress|trustbank|cimb)' as dbank
  from public.transactions d join public.transactions k on k.id = d.duplicate_of
  left join public.source_emails se on se.id = d.source_email_id
  where d.status = 'rejected'
)
select
  (select count(*) from pair where drole <> krole and drole in ('receipt','rail') and krole in ('receipt','rail')) as receipt_alert_pairs,
  (select count(*) from pair where drole = 'rail' and dbank and dparser is null) as pairs_with_ai_read_bank_alert,
  (select count(*) from pair where drole <> krole and kstatus = 'confirmed') as pairs_kept_accepted,
  (select count(*) from pair where drole = krole and drole = 'rail' and dbank) as repeated_bank_alerts,
  (select count(*) from pair where reviewed_at is not null and drole <> krole) as merged_in_review,
  (select count(*) from public.transactions where likely_duplicate_of is not null and status = 'pending') as flagged_waiting,
  (select count(*) from public.transactions t join public.source_emails s on s.id = t.source_email_id
     where t.source_role = 'rail' and s.parser is null and t.status <> 'rejected') as live_ai_read_bank_alerts;
