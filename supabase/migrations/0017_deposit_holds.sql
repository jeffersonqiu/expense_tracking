-- 0017: deposit holds (hotel / car-rental pre-authorisations) are their own kind:
-- shown, never counted as spending; cancelled when the final bill arrives. Safe to re-run.
alter table public.transactions drop constraint if exists transactions_kind_check;
alter table public.transactions add constraint transactions_kind_check
  check (kind in ('spend', 'refund', 'investment', 'transfer', 'income', 'card_payment', 'hold'));
