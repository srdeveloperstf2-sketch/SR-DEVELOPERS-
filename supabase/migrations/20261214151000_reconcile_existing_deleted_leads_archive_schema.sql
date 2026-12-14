-- Production archive/tombstone objects predated migration history tracking.
-- This assertion-only migration records the verified existing schema without
-- replaying the original data migration or re-seeding archived/tombstoned rows.
do $reconcile$
declare missing text[] := array[]::text[];
begin
  if to_regclass('public.crm_deleted_records') is null then missing := array_append(missing,'crm_deleted_records'); end if;
  if to_regclass('public.crm_record_tombstones') is null then missing := array_append(missing,'crm_record_tombstones'); end if;
  if to_regclass('public.crm_records') is null then missing := array_append(missing,'crm_records'); end if;
  if not exists(select 1 from pg_policies where schemaname='public' and tablename='crm_deleted_records' and policyname='crm_deleted_records_admin_read' and cmd='SELECT') then missing := array_append(missing,'archive admin-read policy'); end if;
  if not exists(select 1 from pg_policies where schemaname='public' and tablename='crm_record_tombstones' and policyname='crm_record_tombstones_active_read' and cmd='SELECT') then missing := array_append(missing,'tombstone active-read policy'); end if;
  if not exists(select 1 from pg_trigger where tgname='crm_records_prevent_tombstone_resurrection' and not tgisinternal) then missing := array_append(missing,'tombstone resurrection trigger'); end if;
  if to_regprocedure('public.archive_crm_record(uuid,text)') is null then missing := array_append(missing,'archive_crm_record(uuid,text)'); end if;
  if to_regprocedure('public.restore_crm_record(uuid)') is null then missing := array_append(missing,'restore_crm_record(uuid)'); end if;
  if exists(select 1 from pg_class where oid in ('public.crm_deleted_records'::regclass,'public.crm_record_tombstones'::regclass) and relrowsecurity=false) then missing := array_append(missing,'RLS enabled on archive/tombstones'); end if;
  if cardinality(missing)>0 then raise exception 'Archive schema reconciliation failed; missing: %',array_to_string(missing,', '); end if;
end
$reconcile$;
