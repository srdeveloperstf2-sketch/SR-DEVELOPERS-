-- Roll back only the additive restrictive policies/helper from
-- crm_records_archived_child_rls_guard.sql. Existing permissive policies,
-- records, tombstones, archive payloads, and Admin restore RPC are untouched.
begin;

drop policy if exists crm_records_active_archive_delete_guard on public.crm_records;
drop policy if exists crm_records_active_archive_update_guard on public.crm_records;
drop policy if exists crm_records_active_archive_insert_guard on public.crm_records;
drop policy if exists crm_records_active_archive_select_guard on public.crm_records;

revoke all on function public.crm_child_parent_not_archived(uuid,text,jsonb) from public, anon, authenticated;
drop function if exists public.crm_child_parent_not_archived(uuid,text,jsonb);

commit;
