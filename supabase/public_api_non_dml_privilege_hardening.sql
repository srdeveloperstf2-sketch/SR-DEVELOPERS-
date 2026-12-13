-- REVIEW ONLY — do not apply to production until backup, owner approval, and
-- independent migration review are recorded in RELEASE_READINESS_AUDIT.md.
-- Snapshot reviewed against Supabase project amzqgvyslzvhcilawunc on 2026-12-13.
-- Scope: remove only TRUNCATE, MAINTAIN, TRIGGER, REFERENCES from anon and
-- authenticated on the 17 catalog-confirmed public tables + one view, and
-- from those roles' public-schema table defaults for postgres/supabase_admin.
-- Does not change RLS, DML/SELECT grants, sequences, functions, data, or other schemas.

begin;

do $$
declare
  v_relation_count integer;
  v_acl_entry_count integer;
  v_bad_acl_entry_count integer;
  v_expected_names text[] := array[
    'admin_notifications','attendance','bookings','call_logs','channel_partners',
    'crm_records','employee_activity_summary','followups','leads','leave_requests',
    'partner_commissions','partner_leads','profiles','projects','site_visits',
    'staff_signup_requests','targets','team_messages'
  ];
  v_actual_names text[];
  v_default_count integer;
  v_bad_default_count integer;
begin
  if current_user <> 'postgres' then
    raise exception 'Expected to run as postgres; current_user is %', current_user;
  end if;

  select array_agg(distinct c.relname::text order by c.relname::text),
         count(distinct c.oid), count(*),
         count(*) filter (where e.grantor <> c.relowner or c.relowner <> 'postgres'::regrole or e.is_grantable)
    into v_actual_names, v_relation_count, v_acl_entry_count, v_bad_acl_entry_count
  from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, '{}'::aclitem[])) e
  where n.nspname='public'
    and c.relkind in ('r','p','v','m','f')
    and e.grantee in ('anon'::regrole,'authenticated'::regrole)
    and e.privilege_type in ('TRUNCATE','MAINTAIN','TRIGGER','REFERENCES');

  if v_relation_count <> 18 or v_acl_entry_count <> 144 or v_bad_acl_entry_count <> 0
     or v_actual_names is distinct from v_expected_names then
    raise exception 'Live object ACLs drifted from reviewed snapshot (relations %, ACL entries %, unexpected grantor/grant-option entries %, names %)',
      v_relation_count, v_acl_entry_count, v_bad_acl_entry_count, v_actual_names;
  end if;

  select count(*), count(*) filter (
      where e.grantor <> d.defaclrole
         or e.is_grantable
         or d.defaclrole not in ('postgres'::regrole,'supabase_admin'::regrole)
    )
    into v_default_count, v_bad_default_count
  from pg_default_acl d
  cross join lateral aclexplode(d.defaclacl) e
  where d.defaclnamespace='public'::regnamespace
    and d.defaclobjtype='r'
    and e.grantee in ('anon'::regrole,'authenticated'::regrole)
    and e.privilege_type in ('TRUNCATE','MAINTAIN','TRIGGER','REFERENCES');

  if v_default_count <> 16 or v_bad_default_count <> 0 then
    raise exception 'Public-schema default ACLs drifted from reviewed snapshot (entries %, unexpected entries %)',
      v_default_count, v_bad_default_count;
  end if;
end $$;

revoke truncate, maintain, trigger, references
  on all tables in schema public from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke truncate, maintain, trigger, references on tables from anon, authenticated;
alter default privileges for role supabase_admin in schema public
  revoke truncate, maintain, trigger, references on tables from anon, authenticated;

do $$
declare
  v_remaining_relation_grants integer;
  v_remaining_default_grants integer;
begin
  select count(*) into v_remaining_relation_grants
  from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, '{}'::aclitem[])) e
  where n.nspname='public'
    and c.relkind in ('r','p','v','m','f')
    and e.grantee in ('anon'::regrole,'authenticated'::regrole)
    and e.privilege_type in ('TRUNCATE','MAINTAIN','TRIGGER','REFERENCES');

  select count(*) into v_remaining_default_grants
  from pg_default_acl d
  cross join lateral aclexplode(d.defaclacl) e
  where d.defaclnamespace='public'::regnamespace
    and d.defaclobjtype='r'
    and e.grantee in ('anon'::regrole,'authenticated'::regrole)
    and e.privilege_type in ('TRUNCATE','MAINTAIN','TRIGGER','REFERENCES');

  if v_remaining_relation_grants <> 0 or v_remaining_default_grants <> 0 then
    raise exception 'Privilege verification failed (relation grants %, default grants %)',
      v_remaining_relation_grants, v_remaining_default_grants;
  end if;
end $$;

commit;

