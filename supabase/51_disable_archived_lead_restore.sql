-- S.R. Developers CRM: enforce permanent archive policy for existing installations.
-- Archived lead payloads remain available to Admin export; restore is intentionally disabled.
begin;
revoke all on function public.restore_crm_record(uuid) from public, anon, authenticated;
drop function if exists public.restore_crm_record(uuid);
commit;
