-- Read-only live audit (2026-11-28) confirmed API roles have table privileges that bypass RLS.
-- Revoke RLS-bypassing privileges from API roles and prevent anonymous DML defaults.
-- Keep authenticated DML and existing RLS policies intact. This script changes grants, not data.
-- Review/backup first. Do not run against production without approval.
BEGIN;
REVOKE TRUNCATE, MAINTAIN, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
-- Preserve the current explicit anon INSERT grant on staff_signup_requests; remove other anon DML.
REVOKE SELECT, DELETE, UPDATE ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;
REVOKE INSERT ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;
GRANT INSERT ON TABLE public.staff_signup_requests TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE, MAINTAIN, TRIGGER, REFERENCES ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE TRUNCATE, MAINTAIN, TRIGGER, REFERENCES ON TABLES FROM PUBLIC, anon, authenticated;
-- Fresh live pg_default_acl audit found the same RLS-bypassing defaults in these API schemas.
-- Preserve their normal DML defaults (e.g. Storage API), but remove non-DML privileges.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA storage REVOKE TRUNCATE, MAINTAIN, TRIGGER, REFERENCES ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA graphql REVOKE TRUNCATE, MAINTAIN, TRIGGER, REFERENCES ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA graphql_public REVOKE TRUNCATE, MAINTAIN, TRIGGER, REFERENCES ON TABLES FROM PUBLIC, anon, authenticated;
-- Future public tables should not inherit anonymous/PUBLIC DML; existing signup INSERT is unaffected.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM PUBLIC, anon;
-- Sequence UPDATE permits setval() and is unnecessary for normal nextval()/currval()
-- use by API clients. Preserve SELECT/USAGE for normal sequence-backed inserts.
REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE UPDATE ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE UPDATE ON SEQUENCES FROM PUBLIC, anon, authenticated;

COMMIT;
