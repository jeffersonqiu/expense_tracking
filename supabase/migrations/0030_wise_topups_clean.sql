-- 0030: Wise balance top-ups are transfers: no trip, category, claim or budget attached.
update public.transactions
   set allocation = 'personal', category_id = null, trip_id = null, trip_bucket = null, claim_status = null,
       household_id = null, household_pot = null, giving_kind = null, adhoc_bucket_id = null, project_id = null
 where kind = 'transfer' and description like '%Wise balance top-up%';
