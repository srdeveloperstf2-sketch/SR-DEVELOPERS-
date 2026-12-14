-- S.R. Developers CRM: hide archived-lead child rows from ordinary staff.
-- Draft only. This file has not been applied to any database.
-- Apply only after backup/restore verification, independent review, isolated
-- role tests, owner approval, and classification of all current child orphans.

begin;

do $$
declare
  v_records_rls boolean;
  v_records_force_rls boolean;
  v_records_owner oid;
begin
  if to_regclass('public.crm_records') is null
     or to_regclass('public.crm_record_tombstones') is null
     or to_regclass('public.crm_deleted_records') is null then
    raise exception 'CRM records, tombstones, and archive tables must exist before applying the guard';
  end if;

  select c.relrowsecurity, c.relforcerowsecurity, c.relowner
    into v_records_rls, v_records_force_rls, v_records_owner
  from pg_class c where c.oid = 'public.crm_records'::regclass;

  if not v_records_rls then
    raise exception 'RLS must already be enabled on public.crm_records';
  end if;
  if v_records_force_rls then
    raise exception 'crm_records FORCE ROW LEVEL SECURITY needs a separate archive-function review';
  end if;
  if not exists (
    select 1 from pg_policy p
    where p.polrelid = 'public.crm_records'::regclass
      and p.polname = 'crm_records_read_scope'
      and p.polcmd in ('r','*')
      and p.polpermissive
  ) or exists (
    select 1 from pg_policy p
    where p.polrelid = 'public.crm_records'::regclass
      and p.polcmd in ('r','*')
      and p.polpermissive
      and p.polname <> 'crm_records_read_scope'
  ) then
    raise exception 'Expected exactly the reviewed permissive crm_records_read_scope SELECT policy; re-review current policy combination';
  end if;
  if to_regprocedure('public.current_role()') is null
     or to_regprocedure('public.is_admin()') is null then
    raise exception 'Required CRM role helpers are missing or changed';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.archive_crm_record(uuid,text)')
      and p.prosecdef
      and p.proowner = v_records_owner
  ) then
    raise exception 'The owner-run archive_crm_record function is missing or changed';
  end if;
  if not has_column_privilege('authenticated','public.crm_record_tombstones','record_id','SELECT')
     or not has_column_privilege('authenticated','public.crm_record_tombstones','record_type','SELECT') then
    raise exception 'Authenticated tombstone reads required by the invoker helper are missing';
  end if;
  if to_regprocedure('public.crm_child_parent_not_archived(uuid,text,jsonb)') is not null
     or exists (
       select 1 from pg_policy p
       where p.polrelid='public.crm_records'::regclass
         and p.polname in (
           'crm_records_active_archive_select_guard',
           'crm_records_active_archive_insert_guard',
           'crm_records_active_archive_update_guard',
           'crm_records_active_archive_delete_guard'
         )
     ) then
    raise exception 'An archived-child guard object already exists; inspect it before applying this migration';
  end if;

  -- Missing, malformed, and orphan references must be classified before the
  -- restrictive policies are installed. Current observed orphan(s) remain in
  -- crm_records and cause this transaction to abort; nothing is deleted.
  if exists (
    select 1
    from public.crm_records child
    cross join lateral (select coalesce(
      nullif(btrim(child.payload->>'lead'),''),
      nullif(btrim(child.payload->>'lead_id'),''),
      nullif(btrim(child.payload->>'leadId'),''),
      nullif(btrim(child.payload->>'client_id'),'')
    ) as parent_ref) ref
    where child.record_type in ('followup','visit','booking','call_log')
      and (ref.parent_ref is null or ref.parent_ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ) then
    raise exception 'CRM child records with missing or malformed lead references require owner review before this migration';
  end if;

  if exists (
    select 1
    from public.crm_records child
    cross join lateral (select coalesce(
      nullif(btrim(child.payload->>'lead'),''),
      nullif(btrim(child.payload->>'lead_id'),''),
      nullif(btrim(child.payload->>'leadId'),''),
      nullif(btrim(child.payload->>'client_id'),'')
    ) as parent_ref) ref
    where child.record_type in ('followup','visit','booking','call_log')
      and not exists (
        select 1 from public.crm_records lead_row
        where lead_row.record_type='lead' and lead_row.id=ref.parent_ref::uuid
      )
      and not exists (
        select 1 from public.crm_record_tombstones tombstone
        where tombstone.record_type='lead' and tombstone.record_id=ref.parent_ref::uuid
      )
      and not exists (
        select 1 from public.crm_deleted_records archived
        where archived.record_type='lead' and archived.record_id=ref.parent_ref::uuid
      )
  ) then
    raise exception 'CRM child records have unresolved lead references; classify them before applying this migration';
  end if;
end;
$$;

-- Check every supported parent field. Any missing, malformed, conflicting, or
-- tombstoned parent reference fails closed for ordinary users.
create function public.crm_child_parent_not_archived(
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
  with parent_refs as (
    select lower(btrim(value)) as parent_id
    from unnest(array[
      p_payload->>'lead',
      p_payload->>'lead_id',
      p_payload->>'leadId',
      p_payload->>'client_id'
    ]) as refs(value)
    where nullif(btrim(value),'') is not null
  )
  select case
    when p_record_type = 'lead' then
      not exists (
        select 1 from public.crm_record_tombstones t
        where t.record_type='lead' and t.record_id=p_record_id
      )
    when p_record_type in ('followup','visit','booking','call_log') then
      exists (select 1 from parent_refs)
      and not exists (
        select 1 from parent_refs r
        where r.parent_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      )
      and (select count(distinct r.parent_id) from parent_refs r)=1
      and not exists (
        select 1 from parent_refs r
        join public.crm_record_tombstones t on lower(t.record_id::text)=r.parent_id
        where t.record_type='lead'
      )
    else true
  end;
$$;

revoke all on function public.crm_child_parent_not_archived(uuid,text,jsonb) from public, anon;
grant execute on function public.crm_child_parent_not_archived(uuid,text,jsonb) to authenticated;

drop policy if exists crm_records_active_archive_select_guard on public.crm_records;
create policy crm_records_active_archive_select_guard
  on public.crm_records as restrictive for select to authenticated
  using (
    public.current_role() is not null
    and (public.is_admin() or public.crm_child_parent_not_archived(id,record_type,payload))
  );

drop policy if exists crm_records_active_archive_insert_guard on public.crm_records;
create policy crm_records_active_archive_insert_guard
  on public.crm_records as restrictive for insert to authenticated
  with check (
    public.current_role() is not null
    and (public.is_admin() or public.crm_child_parent_not_archived(id,record_type,payload))
  );

drop policy if exists crm_records_active_archive_update_guard on public.crm_records;
create policy crm_records_active_archive_update_guard
  on public.crm_records as restrictive for update to authenticated
  using (
    public.current_role() is not null
    and (public.is_admin() or public.crm_child_parent_not_archived(id,record_type,payload))
  )
  with check (
    public.current_role() is not null
    and (public.is_admin() or public.crm_child_parent_not_archived(id,record_type,payload))
  );

-- Never hard-delete leads or children of archived leads, including for Admin.
-- The existing archive RPC and Admin restore path remain unchanged.
drop policy if exists crm_records_active_archive_delete_guard on public.crm_records;
create policy crm_records_active_archive_delete_guard
  on public.crm_records as restrictive for delete to authenticated
  using (
    public.current_role() is not null
    and record_type <> 'lead'
    and public.crm_child_parent_not_archived(id,record_type,payload)
  );

commit;

