-- Production security hardening for SECURITY DEFINER functions.
-- Reviewed against the live Supabase Security Advisor on 2026-11-28.
-- Run only after confirming function names/signatures match the live project.
begin;

-- RLS helper functions: authenticated policies may call these; public/anon may not.
revoke execute on function public.can_access_lead(uuid) from public, anon;
revoke execute on function public.can_access_profile(uuid) from public, anon;
revoke execute on function public.current_partner_id() from public, anon;
revoke execute on function public.current_role() from public, anon;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_in_my_team(uuid) from public, anon;
revoke execute on function public.is_manager() from public, anon;
revoke execute on function public.is_partner() from public, anon;

grant execute on function public.can_access_lead(uuid) to authenticated;
grant execute on function public.can_access_lead(uuid) to service_role;
grant execute on function public.can_access_profile(uuid) to authenticated;
grant execute on function public.can_access_profile(uuid) to service_role;
grant execute on function public.current_partner_id() to authenticated;
grant execute on function public.current_partner_id() to service_role;
grant execute on function public.current_role() to authenticated;
grant execute on function public.current_role() to service_role;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_admin() to service_role;
grant execute on function public.is_in_my_team(uuid) to authenticated;
grant execute on function public.is_in_my_team(uuid) to service_role;
grant execute on function public.is_manager() to authenticated;
grant execute on function public.is_manager() to service_role;
grant execute on function public.is_partner() to authenticated;
grant execute on function public.is_partner() to service_role;

-- Trigger/event-trigger functions are not meant to be invoked via PostgREST RPC.
-- PostgreSQL still invokes trigger functions when their triggers fire after these revokes.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
revoke execute on function public.sr_notify_admins(text,text,uuid,text,text,text,text,text,uuid,text,text,text,text,text,text,uuid) from public, anon, authenticated;
revoke execute on function public.sr_notify_attendance_change() from public, anon, authenticated;
revoke execute on function public.sr_notify_leave_change() from public, anon, authenticated;
revoke execute on function public.sr_notify_new_crm_activity() from public, anon, authenticated;
revoke execute on function public.sr_notify_new_lead_record() from public, anon, authenticated;
revoke execute on function public.sr_notify_new_signup_request() from public, anon, authenticated;
revoke execute on function public.sr_notify_new_staff_profile() from public, anon, authenticated;

-- Prevent newly-created public functions from inheriting broad API execute defaults.
-- Global REVOKE is required because schema-local REVOKE cannot remove the built-in PUBLIC EXECUTE default.
-- This affects functions created by these roles in every schema; explicitly grant intended access afterward.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA storage REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA graphql REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA graphql_public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

commit;
