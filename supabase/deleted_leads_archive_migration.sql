-- S.R. Developers CRM: Admin-only deleted-lead archive and cross-device tombstones.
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

-- Tombstones expose only record IDs/types so all active devices can suppress stale local copies.
create table if not exists public.crm_record_tombstones (
  record_id uuid primary key,
  record_type text not null,
  deleted_by uuid not null,
  deleted_at timestamptz not null default now()
);
create index if not exists crm_record_tombstones_type_idx
  on public.crm_record_tombstones(record_type, deleted_at desc);
do $
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (select 1 from pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='crm_record_tombstones') then
    execute 'alter publication supabase_realtime add table public.crm_record_tombstones';
  end if;
end;
$;
alter table public.crm_record_tombstones enable row level security;
drop policy if exists crm_record_tombstones_active_read on public.crm_record_tombstones;
create policy crm_record_tombstones_active_read on public.crm_record_tombstones
  for select to authenticated using (public.current_role() is not null);
revoke all on public.crm_record_tombstones from anon, authenticated;
grant select (record_id, record_type) on public.crm_record_tombstones to authenticated;

-- Even an already-open/stale device cannot upsert a lead after it was archived.
create or replace function public.prevent_crm_record_tombstone_resurrection()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if exists (select 1 from public.crm_record_tombstones t
    where t.record_id = new.id and t.record_type = new.record_type) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists crm_records_prevent_tombstone_resurrection on public.crm_records;
create trigger crm_records_prevent_tombstone_resurrection
before insert or update on public.crm_records
for each row execute function public.prevent_crm_record_tombstone_resurrection();

create or replace function public.archive_crm_record(p_record_id uuid, p_record_type text)
returns uuid language plpgsql security definer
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
  insert into public.crm_record_tombstones(record_id,record_type,deleted_by)
  values(v_row.id,v_row.record_type,auth.uid())
  on conflict(record_id) do update set record_type=excluded.record_type,
    deleted_by=excluded.deleted_by,deleted_at=now();
  delete from public.crm_records where id = v_row.id and record_type = v_row.record_type;
  return v_archive_id;
end;
$$;

create or replace function public.restore_crm_record(p_archive_id uuid)
returns uuid language plpgsql security definer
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
  delete from public.crm_record_tombstones where record_id=v_arch.record_id;
  insert into public.crm_records (id, record_type, payload, owner_id, created_by, updated_at)
  values (v_arch.record_id, v_arch.record_type, v_arch.payload, v_arch.owner_id, v_arch.created_by, now())
  on conflict (id) do nothing;
  if not found then raise exception 'A record with this ID already exists; restore cancelled'; end if;
  delete from public.crm_deleted_records where archive_id = p_archive_id;
  return v_arch.record_id;
end;
$$;

revoke all on function public.archive_crm_record(uuid, text) from public, anon;
revoke all on function public.restore_crm_record(uuid) from public, anon, authenticated, service_role;
grant execute on function public.archive_crm_record(uuid, text) to authenticated;
-- Permanent deletion archive: restore RPC intentionally has no caller grants.

-- Permanently remove child activity when its parent lead is tombstoned.
-- This prevents orphan follow-ups, visits, bookings and call logs from appearing
-- in another employee's CRM after the parent lead is archived.
create or replace function public.purge_deleted_lead_child_activity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $
begin
  if new.record_type <> 'lead' then return new; end if;
  delete from public.crm_records
  where record_type in ('followup','visit','booking','call_log')
    and payload->>'lead' = new.record_id::text;
  return new;
end;
$;

revoke all on function public.purge_deleted_lead_child_activity() from public, anon, authenticated, service_role;
drop trigger if exists purge_deleted_lead_child_activity_after_tombstone on public.crm_record_tombstones;
create trigger purge_deleted_lead_child_activity_after_tombstone
after insert or update of record_type on public.crm_record_tombstones
for each row execute function public.purge_deleted_lead_child_activity();

-- One-time cleanup for child rows belonging to leads already archived.
delete from public.crm_records child
using public.crm_record_tombstones tombstone
where tombstone.record_type='lead'
  and child.record_type in ('followup','visit','booking','call_log')
  and child.payload->>'lead'=tombstone.record_id::text;

-- These three malformed records were permanently removed, not put in the restorable archive.
insert into public.crm_record_tombstones(record_id,record_type,deleted_by)
values
 ('8e9cc5ed-fe08-4bf9-8407-2727c6be50b1','lead','af4a8231-4bd0-4375-8ca6-6931b8718e6e'),
 ('11eb38ee-41f6-4b56-82de-9b5af6aeb2ec','lead','af4a8231-4bd0-4375-8ca6-6931b8718e6e'),
 ('18369370-6265-4b79-b3c5-5bcbd5cab43a','lead','af4a8231-4bd0-4375-8ca6-6931b8718e6e')
on conflict(record_id) do update set record_type=excluded.record_type,
  deleted_by=excluded.deleted_by,deleted_at=now();

commit;
