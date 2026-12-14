-- REVIEW ONLY — rollback restores the risky grants this forward migration removes.
-- Use only with company-owner approval if the forward migration must be reversed.
-- Run as postgres, after confirming the reviewed migration was the only intervening
-- change to these ACLs. Re-run the security preflight immediately after rollback.

begin;

do $$
declare
  v_relation_count integer;
  v_existing_relation_grants integer;
  v_existing_default_grants integer;
begin
  if current_user <> 'postgres' then
    raise exception 'Expected to run as postgres; current_user is %', current_user;
  end if;

  select count(*) into v_relation_count
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('r','p','v','m','f')
    and c.relowner='postgres'::regrole
    and c.relname in (
      'admin_notifications','attendance','bookings','call_logs','channel_partners',
      'crm_records','employee_activity_summary','followups','leads','leave_requests',
      'partner_commissions','partner_leads','profiles','projects','site_visits',
      'staff_signup_requests','targets','team_messages'
    );

  select count(*) into v_existing_relation_grants
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, '{}'::aclitem[])) e
  where n.nspname='public' and c.relname in (
      'admin_notifications','attendance','bookings','call_logs','channel_partners',
      'crm_records','employee_activity_summary','followups','leads','leave_requests',
      'partner_commissions','partner_leads','profiles','projects','site_visits',
      'staff_signup_requests','targets','team_messages'
    )
    and e.grantee in ('anon'::regrole,'authenticated'::regrole)
    and e.privilege_type in ('TRUNCATE','MAINTAIN','TRIGGER','REFERENCES');

  select count(*) into v_existing_default_grants
  from pg_default_acl d cross join lateral aclexplode(d.defaclacl) e
  where d.defaclnamespace='public'::regnamespace and d.defaclobjtype='r'
    and e.grantee in ('anon'::regrole,'authenticated'::regrole)
    and e.privilege_type in ('TRUNCATE','MAINTAIN','TRIGGER','REFERENCES');

  if v_relation_count <> 18 or v_existing_relation_grants <> 0 or v_existing_default_grants <> 0 then
    raise exception 'Rollback preflight failed (expected objects %, existing relation grants %, existing default grants %)',
      v_relation_count, v_existing_relation_grants, v_existing_default_grants;
  end if;
end $$;

grant truncate, maintain, trigger, references on table
  public.admin_notifications, public.attendance, public.bookings, public.call_logs,
  public.channel_partners, public.crm_records, public.employee_activity_summary,
  public.followups, public.leads, public.leave_requests, public.partner_commissions,
  public.partner_leads, public.profiles, public.projects, public.site_visits,
  public.staff_signup_requests, public.targets, public.team_messages
  to anon, authenticated;

alter default privileges for role postgres in schema public
  grant truncate, maintain, trigger, references on tables to anon, authenticated;
alter default privileges for role supabase_admin in schema public
  grant truncate, maintain, trigger, references on tables to anon, authenticated;

commit;

