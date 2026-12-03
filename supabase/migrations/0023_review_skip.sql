-- 0023: skipping a spend in Review sends it to the back of the queue. Safe to re-run.
alter table public.transactions add column if not exists review_skipped_at timestamptz;
