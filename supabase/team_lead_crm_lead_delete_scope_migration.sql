-- S.R. Developers CRM: allow reporting managers/team leaders to delete team-owned leads.
-- Source migration only. Review and verify backup/restore before applying to production.
begin;

drop policy if exists crm_records_delete_scope on public.crm_records;
create policy crm_records_delete_scope on public.crm_records
for delete to authenticated
using (
  public.is_admin()
  or created_by=auth.uid()
  or (
    record_type='lead'
    and owner_id is not null
    and public.is_in_my_team(owner_id)
  )
);

commit;
