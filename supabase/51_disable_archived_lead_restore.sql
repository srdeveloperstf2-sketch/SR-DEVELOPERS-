-- S.R. Developers CRM: enforce permanent archive policy for existing installations.
-- Archived lead payloads remain available to Admin export; restore is intentionally disabled.
-- DROP FUNCTION also removes its EXECUTE grants without requiring a prior grant-state assumption.
drop function if exists public.restore_crm_record(uuid);

-- Cloud Sync's incremental tombstone checkpoint reads deleted_at.
grant select (record_id, record_type, deleted_at) on public.crm_record_tombstones to authenticated;
