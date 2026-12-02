-- S.R. Developers CRM production preflight (SESSION-LOCAL; no persistent writes)
-- Run in Supabase SQL Editor. It creates/drops only its pg_temp report table and reads live catalog/business counts.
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
  public_tables_without_rls integer := 0;
  ensure_rls_trigger_exists boolean := false;
  unsafe_table_privilege_count integer := 0;
  unsafe_default_table_privilege_count integer := 0;
  unsafe_default_function_privilege_count integer := 0;
  anon_definer_exec_count integer := 0;
  auth_notification_exec_count integer := 0;
  migration_count integer := -1;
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

  select count(*) into public_tables_without_rls
    from pg_tables where schemaname='public' and not rowsecurity;
  insert into srcrm_preflight_report values ('Public table RLS coverage',
    case when public_tables_without_rls=0 then 'PASS' else 'FAIL' end,
    'Tables without RLS: '||public_tables_without_rls::text);

  select exists (
    select 1 from pg_event_trigger e
    join pg_proc p on p.oid=e.evtfoid
    join pg_namespace n on n.oid=p.pronamespace
    where e.evtname='ensure_rls'
      and e.evtevent='ddl_command_end'
      and e.evtenabled='O'
      and n.nspname='public'
      and p.proname='rls_auto_enable'
  ) into ensure_rls_trigger_exists;
  insert into srcrm_preflight_report values ('Automatic RLS DDL trigger',
    case when ensure_rls_trigger_exists then 'PASS' else 'FAIL' end,
    case when ensure_rls_trigger_exists then 'ensure_rls event trigger enabled for public.rls_auto_enable'
         else 'Automatic RLS event trigger missing or disabled; new public tables may be created without RLS' end);

  -- pg_class ACLs include PostgreSQL 17 MAINTAIN and PUBLIC grants; catalog expansion
  -- avoids relying on information-schema views for newer privilege types.
  select count(*) into unsafe_table_privilege_count
    from pg_class c
    join pg_namespace n on n.oid=c.relnamespace
    cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl
    left join pg_roles r on r.oid=acl.grantee
    where n.nspname='public'
      and c.relkind in ('r','p','v','m','f')
      and (acl.grantee=0 or r.rolname in ('anon','authenticated'))
      and acl.privilege_type in ('TRUNCATE','MAINTAIN','TRIGGER','REFERENCES');
  insert into srcrm_preflight_report values ('API table privilege audit',
    case when unsafe_table_privilege_count=0 then 'PASS' else 'FAIL' end,
    'RLS-bypassing table grants found: '||unsafe_table_privilege_count::text);

  select count(*) into unsafe_default_table_privilege_count
    from pg_default_acl d
    join pg_namespace n on n.oid=d.defaclnamespace
    cross join lateral aclexplode(d.defaclacl) acl
    left join pg_roles r on r.oid=acl.grantee
    where n.nspname='public' and d.defaclobjtype='r'
      and (acl.grantee=0 or r.rolname in ('anon','authenticated'))
      and acl.privilege_type in ('TRUNCATE','MAINTAIN','TRIGGER','REFERENCES');
  insert into srcrm_preflight_report values ('API default table privilege audit',
    case when unsafe_default_table_privilege_count=0 then 'PASS' else 'FAIL' end,
    'Future table grants with RLS-bypassing privileges found: '||unsafe_default_table_privilege_count::text);

  -- Audit effective default function EXECUTE ACLs, including built-in defaults when no override exists.
  select count(*) into unsafe_default_function_privilege_count
    from pg_roles function_owner
    join pg_namespace schema on schema.nspname='public'
    left join pg_default_acl d on d.defaclrole=function_owner.oid
      and d.defaclnamespace=schema.oid and d.defaclobjtype='f'
    cross join lateral aclexplode(coalesce(d.defaclacl,acldefault('f',function_owner.oid))) acl
    left join pg_roles grantee on grantee.oid=acl.grantee
    where function_owner.rolname in ('postgres','supabase_admin')
      and (acl.grantee=0 or grantee.rolname in ('anon','authenticated'))
      and acl.privilege_type='EXECUTE';
  insert into srcrm_preflight_report values ('API default function privilege audit',
    case when unsafe_default_function_privilege_count=0 then 'PASS' else 'FAIL' end,
    'Future public function execute grants to PUBLIC/anon/authenticated: '||unsafe_default_function_privilege_count::text);

  select count(*) into anon_definer_exec_count
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
      and has_function_privilege('anon',p.oid,'EXECUTE');
  insert into srcrm_preflight_report values ('SECURITY DEFINER anon execution',
    case when anon_definer_exec_count=0 then 'PASS' else 'FAIL' end,
    'SECURITY DEFINER functions executable by anon: '||anon_definer_exec_count::text);

  select count(*) into auth_notification_exec_count
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.proname in ('sr_notify_admins','sr_notify_attendance_change','sr_notify_leave_change','sr_notify_new_crm_activity','sr_notify_new_lead_record','sr_notify_new_signup_request','sr_notify_new_staff_profile')
      and has_function_privilege('authenticated',p.oid,'EXECUTE');
  insert into srcrm_preflight_report values ('Notification RPC execution',
    case when auth_notification_exec_count=0 then 'PASS' else 'FAIL' end,
    'Notification trigger functions executable by authenticated: '||auth_notification_exec_count::text);

  if to_regclass('supabase_migrations.schema_migrations') is null then
    insert into srcrm_preflight_report values ('Migration inventory','WARN','Migration ledger table is absent; reconcile manually-applied SQL before release');
  else
    execute 'select count(*) from supabase_migrations.schema_migrations' into migration_count;
    insert into srcrm_preflight_report values ('Migration inventory',
      case when migration_count>0 then 'PASS' else 'WARN' end,
      'Recorded migrations: '||migration_count::text);
  end if;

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
      select lower(btrim(payload->>'project')),lower(btrim(payload->>'unit')) from public.crm_records
      where record_type='booking'
      and coalesce(lower(payload->>'status'),'') not in ('cancelled','rejected','lost')
      and nullif(btrim(payload->>'project'),'') is not null
      and nullif(btrim(payload->>'unit'),'') is not null
      group by lower(btrim(payload->>'project')),lower(btrim(payload->>'unit')) having count(*)>1
    ) duplicate_groups$q$ into duplicate_booking_count;
    insert into srcrm_preflight_report values ('Duplicate active plot/unit bookings',
      case when duplicate_booking_count=0 then 'PASS' else 'WARN' end,
      'Duplicate groups found: '||duplicate_booking_count::text);
    insert into srcrm_preflight_report values ('Active booking uniqueness index',
      case when to_regclass('public.crm_records_active_booking_project_unit_uq') is not null then 'PASS'
           when to_regclass('public.crm_active_plot_booking_unique') is not null then 'WARN' else 'FAIL' end,
      case when to_regclass('public.crm_records_active_booking_project_unit_uq') is not null then 'Whitespace-normalized unique index prevents concurrent active project/unit duplicates'
           when to_regclass('public.crm_active_plot_booking_unique') is not null then 'Legacy case-insensitive unique index exists; normalized index still needed for whitespace variants'
           else 'No database unique index; app-only checks are not concurrency-safe' end);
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
end
$preflight$;

select check_name,status,detail from srcrm_preflight_report order by
  case status when 'FAIL' then 1 when 'WARN' then 2 when 'INFO' then 3 else 4 end,
  check_name;
