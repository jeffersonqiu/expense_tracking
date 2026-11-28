-- 0016 (one-off, requested by the owner): send the owner's 5 most recently reviewed
-- everyday spends back to Review, exactly like tapping Undo on each, so the new
-- review card (ranked quick picks) can be seen on more data. Their latest decision
-- log entry is removed, as Undo does, so the learning loop doesn't count them twice.
-- Runs once (migration history); on an empty database it does nothing.
with picked as (
  select t.id, t.user_id
    from public.transactions t
    join public.profiles p on p.id = t.user_id and p.is_owner
   where t.status = 'confirmed' and t.duplicate_of is null and t.reviewed_at is not null
     and t.kind = 'spend' and t.allocation in ('personal', 'work', 'household', 'trip')
   order by t.reviewed_at desc
   limit 5
), last_log as (
  select distinct on (d.transaction_id) d.id
    from public.decision_log d join picked on picked.id = d.transaction_id
   order by d.transaction_id, d.decided_at desc
), dropped as (
  delete from public.decision_log where id in (select id from last_log) returning 1
)
update public.transactions t set status = 'pending', reviewed_at = null
  from picked where t.id = picked.id;
