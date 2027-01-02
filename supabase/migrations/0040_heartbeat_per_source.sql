-- One heartbeat per connector copy: the main Gmail script ("main") and extra copies that read
-- one bank's alerts from another mailbox (e.g. "bca"). A quiet extra copy must not hide a dead
-- main script, and vice versa.
alter table public.script_heartbeats add column if not exists source text not null default 'main';
alter table public.script_heartbeats drop constraint if exists script_heartbeats_pkey;
alter table public.script_heartbeats add constraint script_heartbeats_pkey primary key (user_id, source);
alter table public.script_heartbeats drop constraint if exists script_heartbeats_source_check;
alter table public.script_heartbeats add constraint script_heartbeats_source_check check (source ~ '^[a-z]{1,20}$');
