-- 0020: the owner's plan drops Mortgage (not captured by any email) and Household
-- allowance. Safe to re-run.
delete from public.plan_lines l
using public.profiles p
where p.id = l.user_id and p.is_owner and l.name in ('Mortgage', 'Household allowance');
