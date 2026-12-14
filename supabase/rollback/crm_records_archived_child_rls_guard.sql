-- Remove only the additive archived-child RLS guard. No records, grants,
-- tombstones, archive payloads, existing policies, or restore functions change.
begin;
drop policy if exists crm_records_active_archive_delete_guard on public.crm_records;
drop policy if exists crm_records_active_archive_update_guard on public.crm_records;
drop policy if exists crm_records_active_archive_insert_guard on public.crm_records;
drop policy if exists crm_records_active_archive_select_guard on public.crm_records;
drop function if exists public.crm_child_parent_not_archived(uuid,text,jsonb);
commit;

