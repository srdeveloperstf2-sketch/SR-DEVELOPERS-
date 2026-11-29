-- S.R. Developers CRM production preflight (READ-ONLY)
-- Run in Supabase SQL Editor. This report does not change business records or policies.
drop table if exists pg_temp.srcrm_preflight_report;
create temporary table srcrm_preflight_report (
  check_name text not null,
  status text not null,
  detail text not null
);

do $preflight$
declare
  tbl text;
  rls_enabled boolean;
  cols text[];
  missing text[];
  cron_count integer := -1;
  duplicate_booking_count integer := -1;
  active_tokens integer := -1;
  pending_push_jobs integer := -1;
  failed_push_jobs integer := -1;
  trigger_exists boolean := false;
  fn_exists boolean;
  definer_anon_exec_count integer := -1;
  trigger_definer_count integer := -1;
  trigger_authenticated_exec_count integer := -1;
  helper_authenticated_exec_count integer := -1;
  function_default_acl_owners integer := -1;
  function_default_acl_exposed integer := -1;
  unindexed_fk_count integer := -1;
  trigger_function_names text[] := array['rls_auto_enable','sr_notify_admins','sr_notify_attendance_change','sr_notify_leave_change','sr_notify_new_crm_activity','sr_notify_new_lead_record','sr_notify_new_signup_request','sr_notify_new_staff_profile'];
  helper_function_names text[] := array['can_access_lead','can_access_profile','current_partner_id','current_role','is_admin','is_in_my_team','is_manager','is_partner'];
begin
  foreach tbl in array array['profiles','crm_records','admin_notifications','push_device_tokens','crm_push_jobs'] loop
    if to_regclass('public.'||tbl) is null then
      insert into srcrm_preflight_report values ('Table public.'||tbl,'FAIL','Table missing');
    else
      select c.relrowsecurity into rls_enabled from pg_class c where c.oid=to_regclass('public.'||tbl);
      insert into srcrm_preflight_report values ('Table public.'||tbl,'PASS','Exists; RLS='||coalesce(rls_enabled::text,'unknown'));
      if not coalesce(rls_enabled,false) then
        insert into srcrm_preflight_report values ('RLS public.'||tbl,'FAIL','Row Level Security is disabled');
      else
        insert into srcrm_preflight_report values ('RLS public.'||tbl,'PASS','Row Level Security enabled');
      end if;
    end if;
  end loop;

  if to_regclass('public.profiles') is not null then
    select array_agg(column_name order by column_name) into cols from information_schema.columns
      where table_schema='public' and table_name='profiles';
    missing:=array(select unnest(array['id','role','is_active','manager_id','team_leader_id']) except select unnest(coalesce(cols,array[]::text[])));
    insert into srcrm_preflight_report values ('Profile columns',case when coalesce(array_length(missing,1),0)=0 then 'PASS' else 'FAIL' end,
      case when coalesce(array_length(missing,1),0)=0 then 'Required role/reporting columns present' else 'Missing: '||array_to_string(missing,', ') end);
  end if;

  if to_regclass('public.crm_records') is not null then
    select array_agg(column_name order by column_name) into cols from information_schema.columns
      where table_schema='public' and table_name='crm_records';
    missing:=array(select unnest(array['id','record_type','payload','owner_id','created_by','updated_at']) except select unnest(coalesce(cols,array[]::text[])));
    insert into srcrm_preflight_report values ('CRM cloud columns',case when coalesce(array_length(missing,1),0)=0 then 'PASS' else 'FAIL' end,
      case when coalesce(array_length(missing,1),0)=0 then 'Required sync columns present' else 'Missing: '||array_to_string(missing,', ') end);
    execute $q$select count(*) from (
      select lower(payload->>'project'),lower(payload->>'unit') from public.crm_records
      where record_type='booking'
      and coalesce(lower(payload->>'status'),'') not in ('cancelled','rejected','lost')
      group by lower(payload->>'project'),lower(payload->>'unit') having count(*)>1
    ) duplicate_groups$q$ into duplicate_booking_count;
    insert into srcrm_preflight_report values ('Duplicate active plot/unit bookings',
      case when duplicate_booking_count=0 then 'PASS' else 'WARN' end,
      'Duplicate groups found: '||duplicate_booking_count::text);
  end if;

  if to_regclass('public.admin_notifications') is not null then
    select exists(select 1 from pg_trigger where tgrelid=to_regclass('public.admin_notifications') and not tgisinternal and tgname='trg_admin_notifications_enqueue_push') into trigger_exists;
    insert into srcrm_preflight_report values ('Push queue notification trigger',case when trigger_exists then 'PASS' else 'FAIL' end,
      case when trigger_exists then 'Trigger exists' else 'Trigger missing; new admin notifications will not enqueue pushes' end);
  end if;

  if to_regclass('public.push_device_tokens') is not null then
    execute 'select count(*) from public.push_device_tokens where revoked_at is null' into active_tokens;
    insert into srcrm_preflight_report values ('Active push device tokens','INFO','Count: '||active_tokens::text||' (token values intentionally not displayed)');
  end if;
  if to_regclass('public.crm_push_jobs') is not null then
    execute 'select count(*) from public.crm_push_jobs where status in (''pending'',''processing'')' into pending_push_jobs;
    execute 'select count(*) from public.crm_push_jobs where status=''failed''' into failed_push_jobs;
    insert into srcrm_preflight_report values ('Push queue backlog','INFO','Pending/processing: '||pending_push_jobs||'; failed: '||failed_push_jobs);
  end if;

  if to_regclass('cron.job') is not null then
    execute 'select count(*) from cron.job where jobname=''deliver-crm-push''' into cron_count;
    insert into srcrm_preflight_report values ('FCM cron schedule',case when cron_count>0 then 'PASS' else 'FAIL' end,
      'deliver-crm-push schedule count: '||cron_count::text);
  else
    insert into srcrm_preflight_report values ('FCM cron schedule','FAIL','pg_cron cron.job is not available; scheduled delivery cannot be verified');
  end if;

  foreach tbl in array array['is_admin','is_in_my_team','can_access_lead'] loop
    select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname=tbl) into fn_exists;
    insert into srcrm_preflight_report values ('Security helper public.'||tbl,case when fn_exists then 'PASS' else 'FAIL' end,
      case when fn_exists then 'Function exists' else 'Function missing' end);
  end loop;

  -- SECURITY DEFINER API exposure: PUBLIC EXECUTE is inherited by anon.
  select count(*) into definer_anon_exec_count
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef and has_function_privilege('anon',p.oid,'execute');
  insert into srcrm_preflight_report values ('SECURITY DEFINER functions executable by anon',
    case when definer_anon_exec_count=0 then 'PASS' else 'FAIL' end,
    'SECURITY DEFINER functions with effective anon EXECUTE: '||definer_anon_exec_count::text);

  select count(*) into trigger_definer_count
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef and p.proname=any(trigger_function_names);
  select count(*) into trigger_authenticated_exec_count
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef and p.proname=any(trigger_function_names)
    and has_function_privilege('authenticated',p.oid,'execute');
  insert into srcrm_preflight_report values ('Trigger-only SECURITY DEFINER functions executable by authenticated',
    case when trigger_definer_count=8 and trigger_authenticated_exec_count=0 then 'PASS' else 'FAIL' end,
    'Expected trigger-only functions: 8; found: '||trigger_definer_count::text||'; authenticated EXECUTE: '||trigger_authenticated_exec_count::text);

  select count(*) into helper_authenticated_exec_count
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef and p.proname=any(helper_function_names)
    and has_function_privilege('authenticated',p.oid,'execute');
  insert into srcrm_preflight_report values ('RLS helper SECURITY DEFINER grants to authenticated',
    case when helper_authenticated_exec_count=8 then 'PASS' else 'FAIL' end,
    'Expected 8 scoped helpers executable by authenticated; found: '||helper_authenticated_exec_count::text);

  select count(*) into function_default_acl_owners
  from pg_default_acl d join pg_namespace n on n.oid=d.defaclnamespace
    join pg_roles r on r.oid=d.defaclrole
  where n.nspname='public' and d.defaclobjtype='f' and r.rolname in ('postgres','supabase_admin');
  select count(*) into function_default_acl_exposed
  from pg_default_acl d join pg_namespace n on n.oid=d.defaclnamespace
    join pg_roles r on r.oid=d.defaclrole
    cross join lateral aclexplode(d.defaclacl) a
  where n.nspname='public' and d.defaclobjtype='f' and r.rolname in ('postgres','supabase_admin')
    and (a.grantee=0 or a.grantee in (select oid from pg_roles where rolname in ('anon','authenticated')));
  insert into srcrm_preflight_report values ('Default SECURITY DEFINER function ACL',
    case when function_default_acl_owners=2 and function_default_acl_exposed=0 then 'PASS' else 'FAIL' end,
    'Expected hardened defaults for 2 owners; rows: '||function_default_acl_owners::text||'; PUBLIC/anon/authenticated grants: '||function_default_acl_exposed::text);

  select count(*) into unindexed_fk_count
  from pg_constraint c
  where c.contype='f' and c.connamespace=(select oid from pg_namespace where nspname='public')
    and not exists (
      select 1 from pg_index i
      where i.indrelid=c.conrelid and i.indisvalid and i.indisready
        and i.indnkeyatts >= cardinality(c.conkey)
        and (select array_agg(i.indkey[g.ord-1]::smallint order by g.ord)
             from generate_series(1,cardinality(c.conkey)) as g(ord))=c.conkey
    );
  insert into srcrm_preflight_report values ('Missing foreign-key indexes',
    case when unindexed_fk_count=0 then 'PASS' else 'WARN' end,
    'Unindexed public foreign keys: '||unindexed_fk_count::text);
end
$preflight$;

select check_name,status,detail from srcrm_preflight_report order by
  case status when 'FAIL' then 1 when 'WARN' then 2 when 'INFO' then 3 else 4 end,
  check_name;
