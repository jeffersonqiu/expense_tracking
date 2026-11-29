-- 0021: owner's plan groups follow the budget sheet (Insurance, Misc. and Donation);
-- tax lines dropped. Safe to re-run.
update public.plan_lines l set grp = 'Insurance'
  from public.profiles p where p.id = l.user_id and p.is_owner and l.grp = 'Fixed';
update public.plan_lines l set grp = 'Misc. and Donation'
  from public.profiles p where p.id = l.user_id and p.is_owner and l.grp = 'Misc';
delete from public.plan_lines l using public.profiles p
  where p.id = l.user_id and p.is_owner and l.name in ('Income tax', 'Property tax');
