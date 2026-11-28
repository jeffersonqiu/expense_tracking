-- 0014: Investment is its own allocation and never spending. Existing investments
-- (kind 'investment', or filed under the Invest category) move over. Safe to re-run.
alter table public.transactions drop constraint if exists transactions_allocation_check;
alter table public.transactions add constraint transactions_allocation_check
  check (allocation in ('personal', 'work', 'shared', 'household', 'trip', 'giving', 'investment'));

update public.transactions t set allocation = 'investment', kind = 'investment'
 where t.allocation in ('personal', 'shared') and t.trip_id is null
   and (t.kind = 'investment'
        or exists (select 1 from public.categories c where c.id = t.category_id and c.name = 'Invest'));

alter table public.knowledge_facts drop constraint if exists knowledge_facts_allocation_check;
alter table public.knowledge_facts add constraint knowledge_facts_allocation_check
  check (allocation in ('personal', 'work', 'shared', 'household', 'trip', 'giving', 'investment'));
