-- S.R. Developers CRM: Admin-only deleted-lead archive.
-- Apply once after app_cloud_sync_migration.sql and active-staff RLS guards.

begin;

create table if not exists public.crm_deleted_records (
  archive_id uuid primary key default gen_random_uuid(),
  record_id uuid not null,
  record_type text not null,
  payload jsonb not null,
  owner_id uuid,
  created_by uuid,
  deleted_by uuid not null,
  deleted_at timestamptz not null default now()
);
create index if not exists crm_deleted_records_type_deleted_idx
  on public.crm_deleted_records(record_type, deleted_at desc);
alter table public.crm_deleted_records enable row level security;
drop policy if exists crm_deleted_records_admin_read on public.crm_deleted_records;
create policy crm_deleted_records_admin_read on public.crm_deleted_records
  for select to authenticated using (public.current_role() is not null and public.is_admin());
revoke all on public.crm_deleted_records from anon, authenticated;
grant select on public.crm_deleted_records to authenticated;

create or replace function public.archive_crm_record(p_record_id uuid, p_record_type text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.crm_records%rowtype;
  v_archive_id uuid;
begin
  if auth.uid() is null or public.current_role() is null then
    raise exception 'Active authenticated staff required';
  end if;
  select * into v_row from public.crm_records
  where id = p_record_id and record_type = p_record_type for update;
  if not found then return null; end if;
  if not (public.is_admin() or v_row.created_by = auth.uid()
      or v_row.owner_id = auth.uid() or public.is_in_my_team(v_row.owner_id)) then
    raise exception 'You are not allowed to archive this CRM record';
  end if;
  insert into public.crm_deleted_records
    (record_id, record_type, payload, owner_id, created_by, deleted_by)
  values (v_row.id, v_row.record_type, v_row.payload, v_row.owner_id, v_row.created_by, auth.uid())
  returning archive_id into v_archive_id;
  delete from public.crm_records where id = v_row.id and record_type = v_row.record_type;
  return v_archive_id;
end;
$$;

create or replace function public.restore_crm_record(p_archive_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_arch public.crm_deleted_records%rowtype;
begin
  if auth.uid() is null or public.current_role() is null or not public.is_admin() then
    raise exception 'Admin access required';
  end if;
  select * into v_arch from public.crm_deleted_records
  where archive_id = p_archive_id for update;
  if not found then raise exception 'Archived record not found'; end if;
  insert into public.crm_records (id, record_type, payload, owner_id, created_by, updated_at)
  values (v_arch.record_id, v_arch.record_type, v_arch.payload, v_arch.owner_id, v_arch.created_by, now())
  on conflict (id) do nothing;
  if not found then raise exception 'A record with this ID already exists; restore cancelled'; end if;
  delete from public.crm_deleted_records where archive_id = p_archive_id;
  return v_arch.record_id;
end;
$$;

revoke all on function public.archive_crm_record(uuid, text) from public, anon;
revoke all on function public.restore_crm_record(uuid) from public, anon;
grant execute on function public.archive_crm_record(uuid, text) to authenticated;
grant execute on function public.restore_crm_record(uuid) to authenticated;

commit;
