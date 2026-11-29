-- Read-only live audit (2026-11-28) confirmed API roles have table privileges that bypass RLS.
-- Revoke only non-DML table privileges from exposed roles; keep SELECT/INSERT/UPDATE/DELETE
-- and their existing RLS policies intact. This script changes grants, not data.
-- Review/backup first. Do not run against production without approval.
BEGIN;
REVOKE TRUNCATE, MAINTAIN, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE, MAINTAIN, TRIGGER, REFERENCES ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE TRUNCATE, MAINTAIN, TRIGGER, REFERENCES ON TABLES FROM PUBLIC, anon, authenticated;
-- Sequence UPDATE permits setval() and is unnecessary for normal nextval()/currval()
-- use by API clients. Preserve SELECT/USAGE for normal sequence-backed inserts.
REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE UPDATE ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE UPDATE ON SEQUENCES FROM PUBLIC, anon, authenticated;

COMMIT;
