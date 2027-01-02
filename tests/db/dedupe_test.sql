\set ON_ERROR_STOP on
-- Receipt + card alert cleanup (0032) on rows as the AI used to store them.
insert into public.allowed_emails(email) values ('dd@example.com') on conflict do nothing;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000dd', 'dd@example.com');
insert into public.source_emails(id, user_id, gmail_message_id, from_address, received_at, body_text, status, parser) values
  ('e0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000dd', 'h1', 'HSBC <HSBC.Bank.Singapore.Limited@notification.hsbc.com.hk>', '2026-12-13T06:44:58Z', '| Card Number | XXXX-XXXX-XXXX-1234 | Transaction Amount | USD24.50 | Description | NIMBUS |', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000dd', 'h2', 'HSBC <HSBC.Bank.Singapore.Limited@notification.hsbc.com.hk>', '2026-12-13T06:45:35Z', '| Card Number | XXXX-XXXX-XXXX-1234 | Transaction Amount | USD24.50 | Description | NIMBUS |', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000dd', 'v1', 'Nimbus Cloud Inc. <invoice+statements@nimbus.example>', '2026-12-13T06:45:45Z', 'Receipt from Nimbus Cloud Inc. $24.50 Paid on December 12, 2026 with - 1234 Amount paid $24.50 Powered by stripe', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000dd', 'h3', 'HSBC <HSBC.Bank.Singapore.Limited@notification.hsbc.com.hk>', '2026-11-29T14:29:10Z', '| Card Number | XXXX-XXXX-XXXX-1234 | Transaction Amount | SGD26.84 | Description | LINK.COM* QUILLAI, |', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000dd', 'l1', 'Link <notifications@link.com>', '2026-11-29T14:29:17Z', 'QuillAI, Inc $20.00 Charged S$26.84 Payment method Visa •••• 1234', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000000dd', 'h4', 'HSBC <HSBC.Bank.Singapore.Limited@notification.hsbc.com.hk>', '2026-12-17T08:33:51Z', '| Card Number | XXXX-XXXX-XXXX-1234 | Transaction Amount | EUR12.00 | Description | CAFE ROMA |', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000dd', 'h5', 'HSBC <HSBC.Bank.Singapore.Limited@notification.hsbc.com.hk>', '2026-12-10T02:00:00Z', '| Card Number | XXXX-XXXX-XXXX-1234 | Transaction Amount | SGD42.00 | Description | ACME SHOES |', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-0000000000dd', 's1', 'Acme Shoes <orders@acmeshoes.example>', '2026-12-09T08:00:00Z', 'Order total S$40.00', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000dd', 'h6', 'HSBC <HSBC.Bank.Singapore.Limited@notification.hsbc.com.hk>', '2026-12-01T02:00:00Z', '| Card Number | XXXX-XXXX-XXXX-9999 | Transaction Amount | SGD30.00 | Description | CAFE |', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-0000000000dd', 's2', 'Cafe <r@cafe.example>', '2026-12-01T02:05:00Z', 'Paid on Dec 1, 2026 with - 1234 total $30.00', 'transaction', null);

insert into public.transactions(id, user_id, source_email_id, client_ref, occurred_at, amount, currency, base_amount, kind, merchant_raw, merchant, merchant_key, source_role, status, duplicate_of, payment_method) values
  ('d0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000001', 'h1:0', '2026-12-13T06:44:58Z', 24.50, 'USD', 33.20, 'spend', 'NIMBUS', 'Nimbus', 'nimbus', 'receipt', 'pending', null, null),
  ('d0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000002', 'h2:0', '2026-12-13T06:45:35Z', 24.50, 'USD', 33.20, 'spend', 'NIMBUS', 'Nimbus', 'nimbus', 'receipt', 'rejected', 'd0000000-0000-0000-0000-000000000001', null),
  ('d0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000003', 'v1:0', '2026-12-13T06:45:45Z', 24.50, 'USD', 33.21, 'spend', 'Nimbus Cloud Inc.', 'Nimbus Cloud Inc.', 'nimbus inc', 'receipt', 'pending', null, null),
  ('d0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000004', 'h3:0', '2026-11-29T14:29:10Z', 26.84, 'SGD', 26.84, 'spend', 'QuillAI', 'QuillAI', 'quillai', 'receipt', 'pending', null, null),
  ('d0000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000005', 'l1:0', '2026-11-29T14:29:17Z', 20.00, 'USD', 26.83, 'spend', 'QuillAI, Inc', 'QuillAI, Inc', 'quillai inc', 'receipt', 'confirmed', null, null),
  ('d0000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000006', 'h4:0', '2026-12-17T08:33:51Z', 20.00, 'EUR', 28.00, 'spend', 'CAFE ROMA', 'Cafe Roma', 'cafe roma', 'receipt', 'pending', null, null),
  ('d0000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000007', 'h5:0', '2026-12-10T02:00:00Z', 42.00, 'SGD', 42.00, 'spend', 'ACME SHOES', 'Acme Shoes', 'acme shoes', 'receipt', 'pending', null, null),
  ('d0000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000008', 's1:0', '2026-12-09T08:00:00Z', 40.00, 'SGD', 40.00, 'spend', 'Acme Shoes', 'Acme Shoes', 'acme shoes', 'receipt', 'pending', null, null),
  ('d0000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000009', 'h6:0', '2026-12-01T02:00:00Z', 30.00, 'SGD', 30.00, 'spend', 'CAFE', 'Cafe', 'cafe', 'receipt', 'pending', null, null),
  ('d0000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000010', 's2:0', '2026-12-01T02:05:00Z', 30.00, 'SGD', 30.00, 'spend', 'Cafe', 'Cafe', 'cafe', 'receipt', 'pending', null, null);

\i supabase/migrations/0032_receipt_alert_merge.sql
\i supabase/migrations/0032_receipt_alert_merge.sql

\echo '--- after'
select right(id::text, 2) id, source_role role, status, coalesce(right(duplicate_of::text, 2), '') dup, coalesce(right(likely_duplicate_of::text, 2), '') likely, merchant, amount, currency, base_amount, payment_method
from public.transactions where user_id = '00000000-0000-0000-0000-0000000000dd' order by id;

-- Nimbus: one live row, receipt's name, bank's amount and card; both alerts folded in.
select count(*) = 1 as ok from public.transactions where user_id = '00000000-0000-0000-0000-0000000000dd' and merchant_key like 'nimbus%' and status <> 'rejected' \gset
\if :ok \else \echo 'FAIL nimbus not one row' \q \endif
select (merchant = 'Nimbus Cloud Inc.' and amount = 24.50 and currency = 'USD' and payment_method = 'HSBC card ••1234' and status = 'pending') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000003' \gset
\if :ok \else \echo 'FAIL nimbus kept row' \q \endif
select count(*) = 2 as ok from public.transactions where duplicate_of = 'd0000000-0000-0000-0000-000000000003' and status = 'rejected' \gset
\if :ok \else \echo 'FAIL nimbus alerts not folded into the receipt' \q \endif
-- QuillAI: the accepted receipt is kept and takes the bank's SGD amount.
select (status = 'confirmed' and merchant = 'QuillAI, Inc' and amount = 26.84 and currency = 'SGD' and base_amount = 26.84) as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000005' \gset
\if :ok \else \echo 'FAIL quillai kept row' \q \endif
select (status = 'rejected' and duplicate_of = 'd0000000-0000-0000-0000-000000000005') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000004' \gset
\if :ok \else \echo 'FAIL quillai alert not folded in' \q \endif
-- Lone alert: relabelled, untouched otherwise.
select (source_role = 'rail' and status = 'pending' and duplicate_of is null and likely_duplicate_of is null) as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000006' \gset
\if :ok \else \echo 'FAIL lone alert changed' \q \endif
-- Same shop 18 h apart, different amounts: both kept, the alert flagged.
select (status = 'pending' and likely_duplicate_of = 'd0000000-0000-0000-0000-000000000008') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000007' \gset
\if :ok \else \echo 'FAIL likely duplicate not flagged' \q \endif
-- Different cards: never merged.
select count(*) = 2 as ok from public.transactions where id in ('d0000000-0000-0000-0000-000000000009', 'd0000000-0000-0000-0000-000000000010') and status = 'pending' and duplicate_of is null \gset
\if :ok \else \echo 'FAIL different cards merged' \q \endif

-- One-tap merge as the signed-in user (RLS): the flagged alert folds into the receipt.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000dd', false);
select public.merge_duplicate('d0000000-0000-0000-0000-000000000007', 'd0000000-0000-0000-0000-000000000008') = 'd0000000-0000-0000-0000-000000000008' as ok \gset
\if :ok \else \echo 'FAIL merge as user' \q \endif
reset role;
select (amount = 42.00 and merchant = 'Acme Shoes' and payment_method = 'HSBC card ••1234') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000008' \gset
\if :ok \else \echo 'FAIL merged row takes the bank amount' \q \endif
-- Another user cannot merge my rows.
insert into public.allowed_emails(email) values ('other@example.com') on conflict do nothing;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000ee', 'other@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000ee', false);
select public.merge_duplicate('d0000000-0000-0000-0000-000000000009', 'd0000000-0000-0000-0000-000000000010') is null as ok \gset
\if :ok \else \echo 'FAIL cross-user merge' \q \endif
reset role;

-- 0033: invoice (accepted), PayNow (accepted), the shop's receipt two days later (accepted).
insert into public.source_emails(id, user_id, gmail_message_id, from_address, subject, received_at, body_text, status, parser) values
  ('e0000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-0000000000dd', 'xi', 'Pat <messaging-service@post.xero.com>', 'Invoice AI-INV-0001 from ACME INTERIORS PTE. LTD. for Sam Tan', '2026-11-18T01:44:56Z', 'The amount outstanding of SGD 2,345.60 is due on 25 November 2026. View full invoice and pay', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-0000000000dd', 'xp', 'unialerts@uobgroup.com', 'UOB Personal Internet Banking Notification Alerts', '2026-12-12T04:18:41Z', 'You made a PayNow transfer of SGD 2345.60 to ACME INTERIORS PTE (UEN ending 111X)', 'transaction', 'uob'),
  ('e0000000-0000-0000-0000-000000000023', '00000000-0000-0000-0000-0000000000dd', 'xr', 'Pat <messaging-service@post.xero.com>', 'Receipt for Sam Tan for SGD 2,345.60 from ACME INTERIORS PTE. LTD.', '2026-12-14T01:13:54Z', 'Attached is a receipt for your payment of SGD 2,345.60. No action required.', 'transaction', null),
  ('e0000000-0000-0000-0000-000000000024', '00000000-0000-0000-0000-0000000000dd', 'gi', 'Shop <orders@shop.example>', 'ORDER Invoice 10091927', '2026-12-01T01:00:00Z', 'We have successfully received your payment. Amount due 0', 'transaction', null);
insert into public.transactions(id, user_id, source_email_id, client_ref, occurred_at, amount, currency, base_amount, kind, merchant_raw, merchant, merchant_key, source_role, status, payment_method) values
  ('d0000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000021', 'xi:0', '2026-11-18T01:44:56Z', 2345.60, 'SGD', 2345.60, 'spend', 'ACME INTERIORS PTE. LTD.', 'Acme Interiors Pte. Ltd.', 'acme interiors', 'receipt', 'confirmed', null),
  ('d0000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000022', 'xp:0', '2026-12-12T04:18:00Z', 2345.60, 'SGD', 2345.60, 'spend', 'ACME INTERIORS PTE', 'ACME INTERIORS PTE', 'acme interiors', 'rail', 'confirmed', 'UOB PayNow a/c 1111'),
  ('d0000000-0000-0000-0000-000000000023', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000023', 'xr:0', '2026-12-14T01:13:54Z', 2345.60, 'SGD', 2345.60, 'spend', 'ACME INTERIORS PTE. LTD.', 'Acme Interiors Pte. Ltd.', 'acme interiors', 'receipt', 'confirmed', null),
  ('d0000000-0000-0000-0000-000000000024', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000024', 'gi:0', '2026-12-01T01:00:00Z', 80, 'SGD', 80, 'spend', 'Shop', 'Shop', 'shop', 'receipt', 'confirmed', null);

\i supabase/migrations/0033_requests_and_late_receipts.sql
\i supabase/migrations/0033_requests_and_late_receipts.sql

select (status = 'rejected' and duplicate_of is null) as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000021' \gset
\if :ok \else \echo 'FAIL invoice still counted' \q \endif
select count(*) = 1 as ok from public.transactions where id in ('d0000000-0000-0000-0000-000000000022', 'd0000000-0000-0000-0000-000000000023') and status <> 'rejected' \gset
\if :ok \else \echo 'FAIL payment and its receipt not one row' \q \endif
select (status = 'confirmed' and occurred_at = '2026-12-12T04:18:00Z' and amount = 2345.60 and merchant = 'Acme Interiors Pte. Ltd.' and payment_method = 'UOB PayNow a/c 1111') as ok
  from public.transactions where id = 'd0000000-0000-0000-0000-000000000023' \gset
\if :ok \else \echo 'FAIL kept row: receipt name, payment date' \q \endif
select (status = 'confirmed') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000024' \gset
\if :ok \else \echo 'FAIL paid invoice set aside' \q \endif
select count(*) = 1 as ok from public.source_emails where reason = 'payment request' \gset
\if :ok \else \echo 'FAIL invoice email not marked' \q \endif

-- 0034: a ride charged in two parts (upfront + rest) and its receipt; a third unrelated charge.
insert into public.transactions(id, user_id, client_ref, occurred_at, amount, currency, base_amount, kind, merchant_raw, merchant, merchant_key, source_role, status, payment_method) values
  ('d0000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-0000000000dd', 'g1', '2026-12-16T08:58:46Z', 25.40, 'SGD', 25.40, 'spend', 'Grab* A-A1111', 'Grab', 'grab', 'rail', 'pending', 'UOB card 1111'),
  ('d0000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-0000000000dd', 'g2', '2026-12-16T09:50:03Z', 5.60, 'SGD', 5.60, 'spend', 'Grab* A-A1111', 'Grab', 'grab', 'rail', 'pending', 'UOB card 1111'),
  ('d0000000-0000-0000-0000-000000000033', '00000000-0000-0000-0000-0000000000dd', 'g3', '2026-12-16T09:50:37Z', 31.00, 'SGD', 31.00, 'spend', 'Grab (ride)', 'Grab (ride)', 'grab ride', 'receipt', 'confirmed', 'card 1111'),
  ('d0000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-0000000000dd', 'g4', '2026-12-16T10:13:10Z', 13.00, 'SGD', 13.00, 'spend', 'KOUFU @ KCA2', 'Koufu', 'koufu kca2', 'rail', 'pending', 'UOB card 1111');

\i supabase/migrations/0034_split_charges.sql
\i supabase/migrations/0034_split_charges.sql

select count(*) = 2 as ok from public.transactions where duplicate_of = 'd0000000-0000-0000-0000-000000000033' and status = 'rejected' \gset
\if :ok \else \echo 'FAIL split charges not folded' \q \endif
select (status = 'confirmed' and amount = 31.00 and payment_method = 'UOB card 1111') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000033' \gset
\if :ok \else \echo 'FAIL receipt kept with total' \q \endif
select (status = 'pending' and duplicate_of is null) as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000034' \gset
\if :ok \else \echo 'FAIL unrelated charge touched' \q \endif
-- 0035: a bank payment into Wise is a transfer, never spending; Wise spends stay.
insert into public.source_emails(id, user_id, gmail_message_id, from_address, subject, received_at, body_text, status, parser) values
  ('e0000000-0000-0000-0000-000000000044', '00000000-0000-0000-0000-0000000000dd', 'wj', 'Wise <noreply@wise.com>', '358.66 EUR added to Trip Pot', '2026-12-16T20:50:59Z', '| You added 358.66 EUR to Trip Pot. |', 'transaction', null);
insert into public.transactions(id, user_id, source_email_id, client_ref, occurred_at, amount, currency, base_amount, kind, merchant_raw, merchant, merchant_key, source_role, status, payment_method, description) values
  ('d0000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-0000000000dd', null, 'w1', '2026-12-16T20:50:00Z', 500.00, 'SGD', 500.00, 'spend', 'WISE ASIA-PACIFIC PT', 'WISE ASIA-PACIFIC PT', 'wise asia pacific pt', 'rail', 'confirmed', 'UOB PayNow a/c 1111', null),
  ('d0000000-0000-0000-0000-000000000042', '00000000-0000-0000-0000-0000000000dd', null, 'w2', '2026-11-28T05:00:00Z', 4.47, 'SGD', 4.47, 'spend', 'Wise to Siti Rahma', 'Wise to Siti Rahma', 'wise to siti rahma', 'rail', 'confirmed', 'UOB PayNow a/c 1111 → Wise', null),
  ('d0000000-0000-0000-0000-000000000043', '00000000-0000-0000-0000-0000000000dd', null, 'w3', '2026-12-17T12:35:13Z', 100.00, 'EUR', 150.00, 'spend', 'Calzature Uno', 'Calzature Uno', 'calzature uno', 'rail', 'pending', 'Wise card', 'Trip Pot'),
  ('d0000000-0000-0000-0000-000000000044', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000044', 'wj:0', '2026-12-16T20:50:59Z', 358.66, 'EUR', 500.00, 'spend', 'Wise', 'Wise', 'wise', 'receipt', 'pending', null, null),
  ('d0000000-0000-0000-0000-000000000045', '00000000-0000-0000-0000-0000000000dd', null, 'w5', '2026-12-16T03:00:00Z', 12.00, 'SGD', 12.00, 'spend', 'WISELY CAFE', 'Wisely Cafe', 'wisely cafe', 'rail', 'pending', 'UOB PayNow a/c 1111', null),
  ('d0000000-0000-0000-0000-000000000046', '00000000-0000-0000-0000-0000000000dd', null, 'w6', '2026-12-16T21:10:00Z', 90.00, 'SGD', 90.00, 'spend', 'Wise to Budi Santoso', 'Wise to Budi Santoso', 'wise to budi santoso', 'receipt', 'pending', 'Wise', null);

\i supabase/migrations/0035_wise_topups_never_spend.sql
\i supabase/migrations/0035_wise_topups_never_spend.sql

select (kind = 'transfer' and status = 'confirmed' and allocation = 'personal' and trip_id is null and description = 'Wise balance top-up') as ok
  from public.transactions where id = 'd0000000-0000-0000-0000-000000000041' \gset
\if :ok \else \echo 'FAIL bank top-up to Wise still spend' \q \endif
select count(*) = 4 as ok from public.transactions
  where id in ('d0000000-0000-0000-0000-000000000042', 'd0000000-0000-0000-0000-000000000043', 'd0000000-0000-0000-0000-000000000045', 'd0000000-0000-0000-0000-000000000046')
    and kind = 'spend' and status <> 'rejected' \gset
\if :ok \else \echo 'FAIL Wise spend or other PayNow touched' \q \endif
select (status = 'rejected') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000044' \gset
\if :ok \else \echo 'FAIL Wise top-up email still counted' \q \endif
select (status = 'ignored' and reason = 'balance top-up') as ok from public.source_emails where id = 'e0000000-0000-0000-0000-000000000044' \gset
\if :ok \else \echo 'FAIL Wise top-up email not marked' \q \endif
select count(*) = 6 as ok from public.transactions where id::text like 'd0000000-0000-0000-0000-00000000004%' \gset
\if :ok \else \echo 'FAIL rows deleted' \q \endif
-- 0035: the AI's row for Wise's jar top-up email, already typed as a transfer (seen live: "Wise", EUR, pending).
insert into public.source_emails(id, user_id, gmail_message_id, from_address, subject, received_at, body_text, status, parser) values
  ('e0000000-0000-0000-0000-000000000047', '00000000-0000-0000-0000-0000000000dd', 'wj2', 'Wise <noreply@wise.com>', '350.00 EUR added to Trip Pot', '2026-12-16T20:51:00Z', '| You added 350.00 EUR to Trip Pot. |', 'transaction', null);
insert into public.transactions(id, user_id, source_email_id, client_ref, occurred_at, amount, currency, base_amount, kind, merchant_raw, merchant, merchant_key, source_role, status) values
  ('d0000000-0000-0000-0000-000000000047', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000047', 'wj2:0', '2026-12-16T20:51:00Z', 350.00, 'EUR', 500.15, 'transfer', 'Wise', 'Wise', 'wise', 'receipt', 'pending');
\i supabase/migrations/0035_wise_topups_never_spend.sql
select (status = 'rejected') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000047' \gset
\if :ok \else \echo 'FAIL Wise jar top-up transfer row still in Review' \q \endif

-- 0036: a shared city is not a shop, and amounts must fit one spend.
insert into public.transactions(id, user_id, client_ref, occurred_at, amount, currency, base_amount, kind, merchant_raw, merchant, merchant_key, source_role, status, payment_method) values
  ('d0000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-0000000000dd', 'm1', '2026-12-17T09:48:09Z', 40.00, 'EUR', 60.00, 'spend', 'Mcs Milano', 'Mcs Milano', 'mcs milano', 'rail', 'pending', 'Wise card'),
  ('d0000000-0000-0000-0000-000000000052', '00000000-0000-0000-0000-0000000000dd', 'm2', '2026-12-17T11:15:04Z', 92.90, 'EUR', 139.35, 'spend', 'OVS Milano', 'OVS Milano', 'ovs milano', 'receipt', 'pending', null),
  ('d0000000-0000-0000-0000-000000000053', '00000000-0000-0000-0000-0000000000dd', 'm3', '2026-12-17T12:00:00Z', 40.00, 'EUR', 60.00, 'spend', 'Calzature Uno Milano', 'Calzature Uno Milano', 'calzature uno milano', 'rail', 'pending', 'Wise card'),
  ('d0000000-0000-0000-0000-000000000054', '00000000-0000-0000-0000-0000000000dd', 'm4', '2026-12-17T13:30:00Z', 41.00, 'EUR', 61.50, 'spend', 'CALZATURE UNO SRL', 'Calzature Uno', 'calzature uno srl', 'receipt', 'pending', null),
  ('d0000000-0000-0000-0000-000000000055', '00000000-0000-0000-0000-0000000000dd', 'm5', '2026-12-17T14:30:00Z', 90.00, 'EUR', 135.00, 'spend', 'CALZATURE UNO SRL', 'Calzature Uno', 'calzature uno srl', 'receipt', 'pending', null);
update public.transactions set likely_duplicate_of = 'd0000000-0000-0000-0000-000000000051' where id = 'd0000000-0000-0000-0000-000000000052';
update public.transactions set likely_duplicate_of = 'd0000000-0000-0000-0000-000000000053' where id in ('d0000000-0000-0000-0000-000000000054', 'd0000000-0000-0000-0000-000000000055');
\i supabase/migrations/0036_likely_needs_amount.sql
\i supabase/migrations/0036_likely_needs_amount.sql
select (likely_duplicate_of is null) as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000052' \gset
\if :ok \else \echo 'FAIL Milano flag kept' \q \endif
select (likely_duplicate_of is null) as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000055' \gset
\if :ok \else \echo 'FAIL different-amount flag kept' \q \endif
select (likely_duplicate_of = 'd0000000-0000-0000-0000-000000000053') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000054' \gset
\if :ok \else \echo 'FAIL real possible duplicate cleared' \q \endif
-- 0037: Grooming and Fashion; one haircut via a payment processor; Coinhako deposits are transfers.
delete from public.categories where user_id = '00000000-0000-0000-0000-0000000000dd' and name in ('Fashion', 'Grooming');
insert into public.source_emails(id, user_id, gmail_message_id, from_address, subject, received_at, body_text, status, parser) values
  ('e0000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000dd', '1a2b24403f0e7943', 'unialerts@uobgroup.com', 'UOB', '2026-12-26T12:12:09Z', 'PayNow', 'transaction', 'uob'),
  ('e0000000-0000-0000-0000-000000000062', '00000000-0000-0000-0000-0000000000dd', 'other-fomo', 'unialerts@uobgroup.com', 'UOB', '2026-12-20T12:12:09Z', 'PayNow', 'transaction', 'uob');
insert into public.transactions(id, user_id, source_email_id, client_ref, occurred_at, amount, currency, base_amount, kind, merchant_raw, merchant, merchant_key, source_role, status, payment_method, allocation, description) values
  ('d0000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000061', 'f1', '2026-12-26T12:12:00Z', 10.00, 'SGD', 10.00, 'spend', 'FOMO PAY PTE. LTD.', 'FOMO PAY PTE. LTD.', 'fomo pay pte. ltd.', 'rail', 'pending', 'UOB PayNow a/c 1111', 'personal', null),
  ('d0000000-0000-0000-0000-000000000062', '00000000-0000-0000-0000-0000000000dd', 'e0000000-0000-0000-0000-000000000062', 'f2', '2026-12-20T12:12:00Z', 10.00, 'SGD', 10.00, 'spend', 'FOMO PAY PTE. LTD.', 'FOMO PAY PTE. LTD.', 'fomo pay pte. ltd.', 'rail', 'pending', 'UOB PayNow a/c 1111', 'personal', null),
  ('d0000000-0000-0000-0000-000000000063', '00000000-0000-0000-0000-0000000000dd', null, 'c1', '2026-10-25T11:00:00Z', 300.00, 'SGD', 300.00, 'investment', 'SBI COINHAKO TECH PL', 'SBI COINHAKO TECH PL', 'sbi coinhako tech pl', 'rail', 'confirmed', 'UOB PayNow a/c 1111', 'investment', null),
  ('d0000000-0000-0000-0000-000000000064', '00000000-0000-0000-0000-0000000000dd', null, 'c2', '2026-08-30T13:00:00Z', 200.00, 'SGD', 200.00, 'spend', 'HAKO TECHNOLOGY PL', 'HAKO TECHNOLOGY PL', 'hako technology pl', 'rail', 'pending', 'UOB PayNow a/c 1111', 'personal', null),
  ('d0000000-0000-0000-0000-000000000065', '00000000-0000-0000-0000-0000000000dd', null, 'c3', '2026-10-26T07:02:00Z', 50.00, 'SGD', 50.00, 'investment', 'Coinhako', 'Coinhako', 'coinhako', 'receipt', 'confirmed', 'Coinhako Wallet', 'investment', 'Buy 0.0005 BTC');
\i supabase/migrations/0037_grooming_fashion_coinhako.sql
\i supabase/migrations/0037_grooming_fashion_coinhako.sql
select count(*) = 2 and count(distinct sort_order) = 2 as ok from public.categories where user_id = '00000000-0000-0000-0000-0000000000dd' and name in ('Fashion', 'Grooming') \gset
\if :ok \else \echo 'FAIL Fashion/Grooming not added once' \q \endif
select (c.name = 'Grooming') as ok from public.transactions t join public.categories c on c.id = t.category_id where t.id = 'd0000000-0000-0000-0000-000000000061' \gset
\if :ok \else \echo 'FAIL haircut not Grooming' \q \endif
select (category_id is null) as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000062' \gset
\if :ok \else \echo 'FAIL other FOMO Pay spend recategorised' \q \endif
select count(*) = 2 as ok from public.transactions where id in ('d0000000-0000-0000-0000-000000000063', 'd0000000-0000-0000-0000-000000000064')
  and kind = 'transfer' and status = 'confirmed' and allocation = 'personal' and description = 'Coinhako top-up' \gset
\if :ok \else \echo 'FAIL Coinhako deposit not a transfer' \q \endif
select (kind = 'investment') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000065' \gset
\if :ok \else \echo 'FAIL Coinhako BTC buy touched' \q \endif
-- 0038: Settle-up and Interest; the 'settle' household pot is allowed everywhere.
\i supabase/migrations/0038_settle_up_interest.sql
\i supabase/migrations/0038_settle_up_interest.sql
select count(*) = 2 as ok from public.categories where user_id = '00000000-0000-0000-0000-0000000000dd' and name in ('Settle-up', 'Interest') \gset
\if :ok \else \echo 'FAIL Settle-up/Interest not added once' \q \endif
select (select sort_order from public.categories where user_id = '00000000-0000-0000-0000-0000000000dd' and name = 'Other')
     > (select sort_order from public.categories where user_id = '00000000-0000-0000-0000-0000000000dd' and name = 'Interest') as ok \gset
\if :ok \else \echo 'FAIL Other should stay last' \q \endif
select not exists (select 1 from pg_constraint where contype = 'c' and conrelid in ('public.transactions'::regclass, 'public.merchant_rules'::regclass, 'public.knowledge_facts'::regclass)
  and pg_get_constraintdef(oid) ~ 'allowance' and pg_get_constraintdef(oid) !~ 'settle') as ok \gset
\if :ok \else \echo 'FAIL an old pot check still blocks settle' \q \endif
-- 0039: House insurance; the named policy (matched by hash) gets an auto-file rule and its rows move.
insert into public.households(id, name, owner_id) values ('a0000000-0000-0000-0000-0000000000dd', 'Home', '00000000-0000-0000-0000-0000000000dd') on conflict do nothing;
insert into public.transactions(id, user_id, client_ref, occurred_at, amount, currency, base_amount, kind, merchant_raw, merchant, merchant_key, source_role, status, payment_method, allocation) values
  ('d0000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-0000000000dd', 'pr1', '2026-12-29T02:47:00Z', 40.06, 'SGD', 40.06, 'spend', 'Insurer Z9999999', 'Insurer Z9999999', 'insurer z9999999', 'rail', 'pending', 'UOB card 1111', 'personal'),
  ('d0000000-0000-0000-0000-000000000072', '00000000-0000-0000-0000-0000000000dd', 'pr2', '2026-11-30T02:37:00Z', 40.06, 'SGD', 40.06, 'spend', 'Insurer Z9999999', 'Insurer Z9999999', 'insurer z9999999', 'rail', 'confirmed', 'UOB card 1111', 'personal'),
  ('d0000000-0000-0000-0000-000000000073', '00000000-0000-0000-0000-0000000000dd', 'pr3', '2026-11-30T02:37:00Z', 120.00, 'SGD', 120.00, 'spend', 'Prudential B1234567', 'Prudential B1234567', 'prudential b1234567', 'rail', 'pending', 'UOB card 1111', 'personal');
-- The migration names the real policy by hash only; run it with the hash of this made-up one.
\! sed "s/d458d53b7fc4b6c22aae38a0ffecc318/$(printf 'insurer z9999999' | md5sum | cut -c1-32)/g" supabase/migrations/0039_house_insurance.sql > /tmp/0039_test.sql
\i /tmp/0039_test.sql
\i /tmp/0039_test.sql
select count(*) = 1 as ok from public.categories where user_id = '00000000-0000-0000-0000-0000000000dd' and name = 'House insurance' \gset
\if :ok \else \echo 'FAIL House insurance not added once' \q \endif
select count(*) = 2 as ok from public.transactions t join public.categories c on c.id = t.category_id
 where t.id in ('d0000000-0000-0000-0000-000000000071', 'd0000000-0000-0000-0000-000000000072') and c.name = 'House insurance'
   and t.allocation = 'household' and t.household_pot = 'bills' and t.status = 'confirmed' and t.household_id = 'a0000000-0000-0000-0000-0000000000dd' \gset
\if :ok \else \echo 'FAIL policy rows not House insurance' \q \endif
select (category_id is null and allocation = 'personal' and status = 'pending') as ok from public.transactions where id = 'd0000000-0000-0000-0000-000000000073' \gset
\if :ok \else \echo 'FAIL another Prudential policy was moved' \q \endif
select count(*) = 1 as ok from public.merchant_rules where user_id = '00000000-0000-0000-0000-0000000000dd' and merchant_key = 'insurer z9999999' and auto_accept \gset
\if :ok \else \echo 'FAIL no auto-file rule' \q \endif
-- 0040: one heartbeat per script copy ("main", "bca").
insert into public.script_heartbeats(user_id, source, last_seen_at) values
  ('00000000-0000-0000-0000-0000000000dd', 'main', now()), ('00000000-0000-0000-0000-0000000000dd', 'bca', now());
insert into public.script_heartbeats(user_id, last_seen_at) values ('00000000-0000-0000-0000-0000000000dd', now())
  on conflict (user_id, source) do update set sent = 7;
select count(*) = 2 and sum(sent) = 7 as ok from public.script_heartbeats where user_id = '00000000-0000-0000-0000-0000000000dd' \gset
\if :ok \else \echo 'FAIL heartbeats per source' \q \endif
\set ON_ERROR_STOP off
insert into public.script_heartbeats(user_id, source, last_seen_at) values ('00000000-0000-0000-0000-0000000000dd', 'BCA!', now());
\set ON_ERROR_STOP on
select count(*) = 2 as ok from public.script_heartbeats where user_id = '00000000-0000-0000-0000-0000000000dd' \gset
\if :ok \else \echo 'FAIL bad source accepted' \q \endif
-- 0041: key scope. Existing keys are ingest keys; only 'ingest' and 'sheet' exist.
do $$
declare u uuid := (select id from auth.users limit 1);
begin
  insert into public.ingest_keys(user_id, label, key_hash, key_prefix) values (u, 'old', 'scope-test-1', 'x');
  if (select scope from public.ingest_keys where key_hash = 'scope-test-1') <> 'ingest' then raise exception '0041: default scope'; end if;
  insert into public.ingest_keys(user_id, label, key_hash, key_prefix, scope) values (u, 'sheet', 'scope-test-2', 'x', 'sheet');
  begin
    insert into public.ingest_keys(user_id, label, key_hash, key_prefix, scope) values (u, 'bad', 'scope-test-3', 'x', 'admin');
    raise exception '0041: bad scope accepted';
  exception when check_violation then null;
  end;
  delete from public.ingest_keys where key_hash like 'scope-test-%';
end $$;

\echo 'DEDUPE DB TESTS PASSED'

