-- BCA connector (second mailbox) status. Counts only: the Actions log is public.
with e as (
  select s.* from public.source_emails s
  where lower(s.from_address) ~ '(@|\.)(bca\.co\.id|klikbca\.com)'
), t as (
  select t.* from public.transactions t join e on e.id = t.source_email_id
)
select
  (select count(*) from public.script_heartbeats where source = 'bca') as bca_heartbeats,
  (select round(extract(epoch from now() - max(last_seen_at)) / 60) from public.script_heartbeats where source = 'bca') as bca_minutes_since_sync,
  (select max(script_version) from public.script_heartbeats where source = 'bca') as bca_script_version,
  (select bool_or(last_error is not null) from public.script_heartbeats where source = 'bca') as bca_has_error,
  (select count(*) from e) as bca_emails,
  (select to_char(min(received_at), 'YYYY-MM') || ' .. ' || to_char(max(received_at), 'YYYY-MM') from e) as bca_email_months,
  (select to_char(min(received_at) at time zone 'Asia/Jakarta', 'YYYY-MM-DD') || ' .. ' || to_char(max(received_at) at time zone 'Asia/Jakarta', 'YYYY-MM-DD')
     from e where lower(from_address) ~ '(@|\.)bca\.co\.id') as mybca_email_days,
  (select string_agg(status || ':' || n, ' ') from (select status, count(*) n from e group by 1) x) as emails_by_status,
  (select string_agg(coalesce(parser, 'ai') || ':' || n, ' ') from (select parser, count(*) n from e where status = 'transaction' group by 1) x) as txn_emails_by_reader,
  (select string_agg(coalesce(reason, '-') || ':' || n, ' | ') from (select reason, count(*) n from e where status <> 'transaction' group by 1) x) as non_txn_reasons,
  (select count(*) from t) as bca_txns,
  (select string_agg(status || ':' || n, ' ') from (select status, count(*) n from t group by 1) x) as txns_by_status,
  (select string_agg(kind || '/' || currency || ':' || n, ' ') from (select kind, currency, count(*) n from t group by 1, 2) x) as txns_by_kind_currency,
  (select string_agg(coalesce(classifier, '-') || ':' || n, ' ') from (select classifier, count(*) n from t group by 1) x) as txns_by_classifier,
  (select count(*) from t where base_amount is null and status <> 'rejected') as txns_without_sgd,
  (select count(*) from t where amount = 0) as txns_zero_amount,
  (select to_char(min(received_at), 'YYYY-MM-DD') from public.source_emails s where s.status = 'transaction'
     and lower(s.from_address) !~ '(@|\.)(bca\.co\.id|klikbca\.com)') as app_data_starts,
  (select count(*) from e where received_at < (select min(received_at) from public.source_emails s where s.status = 'transaction'
     and lower(s.from_address) !~ '(@|\.)(bca\.co\.id|klikbca\.com)')) as bca_emails_before_app_start,
  (select count(*) from t where currency = 'IDR' and occurred_at >= '2027-01-01T00:00:00+07' and occurred_at < '2027-01-02T00:00:00+07'
     and md5(amount::text) = 'e5b5e90c2c69f7f3cd27af471e3c5034') as jan1_qris_rows;
