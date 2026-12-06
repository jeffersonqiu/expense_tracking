-- Household is regular home spending (groceries, bills, maintenance). Renovations and
-- other one-off projects are irregular, so they move to Ad hoc, reviewed yearly.
-- Each household project becomes an ad hoc bucket (same name) for the person who paid.

insert into public.adhoc_buckets (user_id, name)
select distinct t.user_id, left(coalesce(p.name, 'Home project'), 60)
from public.transactions t
left join public.household_projects p on p.id = t.project_id
where t.allocation = 'household' and (t.household_pot = 'project' or t.project_id is not null)
on conflict (user_id, name) do nothing;

update public.transactions t
set allocation = 'adhoc',
    adhoc_bucket_id = (
      select b.id from public.adhoc_buckets b
      where b.user_id = t.user_id
        and b.name = left(coalesce((select p.name from public.household_projects p where p.id = t.project_id), 'Home project'), 60)
    ),
    household_id = null,
    household_pot = null,
    project_id = null
where t.allocation = 'household'
  and (t.household_pot = 'project' or t.project_id is not null);

update public.plan_lines set source = 'adhoc' where source ilike 'household:project';

update public.knowledge_facts set allocation = 'adhoc', pot = null, updated_at = now()
where pot = 'project';
