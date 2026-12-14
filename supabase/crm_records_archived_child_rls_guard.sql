-- S.R. Developers CRM: hide archived-lead child rows from normal staff at RLS.
-- Draft only. Review live policies, verified backup/restore, and owner approval
-- are required before applying this migration to production.
--
-- The four existing crm_records policies remain intact. These additional
-- RESTRICTIVE policies are ANDed with existing permissive role/owner scope.

begin;

do $$
declare
  v_records_rls boolean;
  v_records_force_rls boolean;
  v_records_owner oid;
begin
  if to_regclass('public.crm_records') is null
     or to_regclass('public.crm_record_tombstones') is null then
    raise exception 'crm_records and crm_record_tombstones must exist before applying the archive RLS guard';
  end if;

  select c.relrowsecurity, c.relforcerowsecurity, c.relowner
    into v_records_rls, v_records_force_rls, v_records_owner
  from pg_class c
  where c.oid = 'public.crm_records'::regclass;

  if not v_records_rls then
    raise exception 'RLS must already be enabled on public.crm_records';
  end if;
  if v_records_force_rls then
    raise exception 'crm_records FORCE ROW LEVEL SECURITY requires a separate archive-function review';
  end if;
  if not exists (
    select 1 from pg_policy p
    where p.polrelid = 'public.crm_records'::regclass
      and p.polname = 'crm_records_read_scope'
      and p.polcmd = 'r'
      and p.polpermissive
  ) then
    raise exception 'Expected permissive crm_records_read_scope policy was not found; stop and review current policies';
  end if;
  if not exists (
    select 1
    from pg_proc p
    where p.oid = to_regprocedure('public.archive_crm_record(uuid,text)')
      and p.prosecdef
      and p.proowner = v_records_owner
  ) then
    raise exception 'The owner-run archive_crm_record function is missing or changed; stop and review soft-delete behavior';
  end if;
end;
$$;

-- Compare the four supported legacy/current parent fields without casting
-- untrusted JSON text to UUID. Tombstone IDs are already readable to active
-- authenticated staff for client-side stale-cache suppression.
create or replace function public.crm_child_parent_not_archived(
  p_record_id uuid,
  p_record_type text,
  p_payload jsonb
)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  with parent_ref as (
    select coalesce(
      nullif(lower(btrim(p_payload->>'lead')), ''),
      nullif(lower(btrim(p_payload->>'lead_id')), ''),
      nullif(lower(btrim(p_payload->>'leadId')), ''),
      nullif(lower(btrim(p_payload->>'client_id')), '')
    ) as lead_id
  )
  select case
    when p_record_type = 'lead' then
      not exists (
        select 1
        from public.crm_record_tombstones t
        where t.record_type = 'lead'
          and t.record_id = p_record_id
      )
    when p_record_type in ('followup','visit','booking','call_log') then
      parent_ref.lead_id is not null
      and not exists (
        select 1
        from public.crm_record_tombstones t
        where t.record_type = 'lead'
          and lower(t.record_id::text) = parent_ref.lead_id
      )
    else true
  end
  from parent_ref;
$$;

revoke all on function public.crm_child_parent_not_archived(uuid,text,jsonb) from public, anon;
grant execute on function public.crm_child_parent_not_archived(uuid,text,jsonb) to authenticated;

drop policy if exists crm_records_active_archive_select_guard on public.crm_records;
create policy crm_records_active_archive_select_guard
  on public.crm_records as restrictive for select to authenticated
  using (
    public.current_role() is not null
    and (
      public.is_admin()
      or public.crm_child_parent_not_archived(id, record_type, payload)
    )
  );

drop policy if exists crm_records_active_archive_insert_guard on public.crm_records;
create policy crm_records_active_archive_insert_guard
  on public.crm_records as restrictive for insert to authenticated
  with check (
    public.current_role() is not null
    and (
      public.is_admin()
      or public.crm_child_parent_not_archived(id, record_type, payload)
    )
  );

drop policy if exists crm_records_active_archive_update_guard on public.crm_records;
create policy crm_records_active_archive_update_guard
  on public.crm_records as restrictive for update to authenticated
  using (
    public.current_role() is not null
    and (
      public.is_admin()
      or public.crm_child_parent_not_archived(id, record_type, payload)
    )
  )
  with check (
    public.current_role() is not null
    and (
      public.is_admin()
      or public.crm_child_parent_not_archived(id, record_type, payload)
    )
  );

-- Leads must be archived through archive_crm_record, never hard-deleted via
-- the normal authenticated table API. The security-definer archive RPC remains
-- the reversible path and Admin restore remains unchanged.
drop policy if exists crm_records_active_archive_delete_guard on public.crm_records;
create policy crm_records_active_archive_delete_guard
  on public.crm_records as restrictive for delete to authenticated
  using (
    public.current_role() is not null
    and record_type <> 'lead'
    and (
      public.is_admin()
      or public.crm_child_parent_not_archived(id, record_type, payload)
    )
  );

commit;
