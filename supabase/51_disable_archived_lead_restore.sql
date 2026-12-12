-- S.R. Developers CRM: enforce permanent archive policy for existing installations.
-- Archived lead payloads remain available to Admin export; restore is intentionally disabled.
-- DROP FUNCTION also removes its EXECUTE grants without requiring a prior grant-state assumption.
drop function if exists public.restore_crm_record(uuid);
