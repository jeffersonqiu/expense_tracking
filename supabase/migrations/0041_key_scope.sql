-- A key is for one job: 'ingest' (Gmail Apps Script posts emails) or 'sheet' (a Google Sheet
-- reads household rows, read-only). Existing keys stay ingest keys.
alter table public.ingest_keys add column if not exists scope text not null default 'ingest';
do $$ begin
  alter table public.ingest_keys add constraint ingest_keys_scope_check check (scope in ('ingest', 'sheet'));
exception when duplicate_object then null; end $$;
