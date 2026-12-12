-- S.R. Developers CRM: login and team-load performance indexes
-- Safe additive migration. Does not change RLS policies or employee visibility.
begin;

-- Login loads tombstones by record_type and record_id order. The previous
-- (record_type, deleted_at) index did not support that ordered keyset scan.
create index if not exists crm_record_tombstones_type_record_idx
  on public.crm_record_tombstones (record_type, record_id);

-- Refresh only recent tombstones instead of rescanning the complete archive on every refresh.
-- record_id is the deterministic tie-breaker for identical deletion timestamps.
create index if not exists crm_record_tombstones_type_deleted_record_idx
  on public.crm_record_tombstones (record_type, deleted_at, record_id);

-- Keep active reporting-line lookups covered by compact partial indexes.
create index if not exists profiles_active_manager_lookup_idx
  on public.profiles (manager_id, id)
  where is_active = true;

create index if not exists profiles_active_team_leader_lookup_idx
  on public.profiles (team_leader_id, id)
  where is_active = true;

commit;
