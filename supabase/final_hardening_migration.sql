-- S.R. Developers CRM: final hardening migration
-- Run once in Supabase SQL Editor after ONE_TIME_SETUP.sql,
-- app_cloud_sync_migration.sql and staff_signup_migration.sql.
begin;

alter table public.profiles
  add column if not exists team_leader_id uuid references public.profiles(id);

create index if not exists profiles_manager_id_idx on public.profiles(manager_id);
create index if not exists profiles_team_leader_id_idx on public.profiles(team_leader_id);

-- A manager can see all descendants; a team leader can see assigned executives.
create or replace function public.is_in_my_team(target uuid)
returns boolean
language sql stable security definer
set search_path=public,auth
as $$
  with recursive team(id) as (
    select p.id
    from public.profiles p
    where p.is_active=true
      and (p.manager_id=auth.uid() or p.team_leader_id=auth.uid())
    union
    select p.id
    from public.profiles p
    join team t on (p.manager_id=t.id or p.team_leader_id=t.id)
    where p.is_active=true
  )
  select exists(select 1 from team where id=target)
$$;

create or replace function public.can_access_profile(target uuid)
returns boolean language sql stable security definer set search_path=public,auth as $func$
  select public.is_admin() or target=auth.uid() or public.is_in_my_team(target)
$func$;

create or replace function public.can_access_lead(target uuid)
returns boolean language sql stable security definer set search_path=public,auth as $func$
  select public.is_admin() or exists(
    select 1 from public.leads l
    where l.id=target and (
      l.assigned_to=auth.uid()
      or l.created_by=auth.uid()
      or public.is_in_my_team(l.assigned_to)
    )
  )
$func$;
grant execute on function public.can_access_lead(uuid) to authenticated;

-- Team Leaders and Managers may assign new leads to members in their recursive team.
drop policy if exists leads_insert_self on public.leads;
create policy leads_insert_self on public.leads for insert to authenticated
with check (created_by=auth.uid() and (assigned_to=auth.uid() or public.is_admin() or public.is_in_my_team(assigned_to)));

-- Team Leaders and Managers may update leads within their recursive reporting scope.
-- Keep reassignment constrained to self/team/admin so scope cannot be escalated.
drop policy if exists leads_update_scope on public.leads;
create policy leads_update_scope on public.leads for update to authenticated
using (public.can_access_lead(id))
with check (public.is_admin() or assigned_to=auth.uid() or public.is_in_my_team(assigned_to));

drop policy if exists profiles_read_scope on public.profiles;
create policy profiles_read_scope on public.profiles for select to authenticated
using (public.can_access_profile(id));

-- Cloud rows inherit their staff ownership; manager and team-leader access
-- follows the profile reporting tree. Admin retains company-wide access.
drop policy if exists crm_records_read_scope on public.crm_records;
create policy crm_records_read_scope on public.crm_records for select to authenticated
using (public.is_admin() or created_by=auth.uid() or owner_id=auth.uid() or public.is_in_my_team(owner_id));

drop policy if exists crm_records_insert_scope on public.crm_records;
create policy crm_records_insert_scope on public.crm_records for insert to authenticated
with check (
  created_by=auth.uid()
  and (owner_id=auth.uid() or public.is_admin() or public.is_in_my_team(owner_id))
);

drop policy if exists crm_records_update_scope on public.crm_records;
create policy crm_records_update_scope on public.crm_records for update to authenticated
using (public.is_admin() or created_by=auth.uid() or owner_id=auth.uid() or public.is_in_my_team(owner_id))
with check (public.is_admin() or owner_id=auth.uid() or public.is_in_my_team(owner_id));

-- Keep creator attribution immutable for non-admin clients. RLS WITH CHECK sees
-- only the new row, so it cannot by itself compare created_by before and after.
create or replace function public.crm_records_guard_creator_change()
returns trigger
language plpgsql
security invoker
set search_path=public,auth
as $
begin
  if new.created_by is distinct from old.created_by
     and not public.is_admin()
     and auth.role() is distinct from 'service_role' then
    raise exception 'created_by cannot be changed by non-admin users'
      using errcode='42501';
  end if;
  return new;
end;
$;
revoke all on function public.crm_records_guard_creator_change() from public, anon, authenticated;
drop trigger if exists crm_records_guard_creator_change on public.crm_records;
create trigger crm_records_guard_creator_change
before update of created_by on public.crm_records
for each row execute function public.crm_records_guard_creator_change();

drop policy if exists crm_records_delete_scope on public.crm_records;
create policy crm_records_delete_scope on public.crm_records for delete to authenticated
using (public.is_admin() or created_by=auth.uid());

grant execute on function public.is_in_my_team(uuid) to authenticated;
grant execute on function public.can_access_profile(uuid) to authenticated;

-- Prevent active project/unit duplicates using the same normalized index as the standalone booking guard.
-- Applying both migration files is idempotent and does not create overlapping indexes.
-- If existing duplicates block this index, resolve them before applying; no data is deleted.
create unique index if not exists crm_records_active_booking_project_unit_uq
on public.crm_records (lower(btrim(payload->>'project')), lower(btrim(payload->>'unit')))
where record_type='booking'
  and coalesce(lower(payload->>'status'),'') not in ('cancelled','rejected','lost')
  and nullif(btrim(payload->>'project'),'') is not null
  and nullif(btrim(payload->>'unit'),'') is not null;

commit;
