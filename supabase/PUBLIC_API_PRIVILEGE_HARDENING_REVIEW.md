# Public API table privilege hardening — review note

**Status: source proposal only. Not applied to Supabase.** The forward and rollback scripts are guarded against catalog drift and run in transactions. Production use still requires an integrity-verified encrypted backup, migration-ledger reconciliation, independent review, and explicit company-owner approval.

## Read-only catalog evidence (13 December 2026)

- Production project `amzqgvyslzvhcilawunc` is active on PostgreSQL 17.11.
- All 20 public tables have RLS enabled. This does not make `TRUNCATE`, `MAINTAIN`, `TRIGGER`, or `REFERENCES` subject to row policies.
- Direct ACLs grant each of those four privileges to both `anon` and `authenticated` on 17 public tables and `employee_activity_summary`: 144 object ACL entries total. The entries are direct grants from object owner `postgres`, without grant option.
- `crm_deleted_records`, `crm_record_tombstones`, and `employee_login_rate_limits` have no matching direct ACL grants.
- `pg_default_acl` contains 16 matching future-table privilege entries in schema `public`: the four privileges for both API roles under creators `postgres` and `supabase_admin`.
- `employee_activity_summary` is owned by `postgres` and has `security_invoker=true`. `anon` has no `SELECT`; `authenticated` does. Both have the four flagged ACL privileges. The proposal leaves `SELECT` and the view definition untouched.

## Change scope and rollback

`public_api_non_dml_privilege_hardening.sql` removes only `TRUNCATE`, `MAINTAIN`, `TRIGGER`, and `REFERENCES` from public table-like objects and from public-schema table defaults for `postgres` and `supabase_admin`. It aborts unless the current catalog matches the reviewed 18-object, 144-entry, 16-default-entry snapshot, then checks that all target grants are gone before commit.

`rollback/restore_public_api_non_dml_privileges.sql` restores the reviewed direct object grants and future-table defaults. It also has a drift guard. This intentionally reopens the original exposure; use only as an approved outage rollback, then re-run the security preflight and plan a corrected forward migration.

Neither script changes RLS, DML/SELECT grants, sequences, functions, data, or another schema. The explicit object grants and default ACL changes are each in the same transaction.

## Review findings and gates

- PR #2 is broader: it also changes anon/PUBLIC DML, sequence `UPDATE`, table defaults in `storage`/`graphql`/`graphql_public`, global and schema-specific function defaults, security-definer RPC grants, booking uniqueness, employee reset endpoint behavior, Android workflow, and role/source logic. It is not reversible as one unit. Review those independent scopes separately; do not apply its public grant script together with this proposal.
- The live migration ledger has five entries and has not been reconciled against every repository SQL file. Confirm actual applied schema and grant history first.
- The backup workflow has three consecutive observed failures because `SUPABASE_DB_URL` is missing. Configure both backup secrets only through the approved private GitHub Actions secrets process, then produce and validate a restorable encrypted artifact and perform a restore drill in an isolated project.
- Before any approved production application: capture the exact preflight output; confirm the project ref; run the guarded migration as `postgres`; verify all four privileges are false for both API roles across the 18 objects; confirm intended authenticated DML and `employee_activity_summary` SELECT remain; run the Admin/Manager/Team Leader/Sales Executive acceptance matrix; retain post-migration catalog output and workflow/audit evidence.
- If the preflight aborts, stop. Reconcile differences and review an updated script; do not loosen guards to force a pass.

## Validation evidence

Static regression tests check scope, snapshot guards, post-checks, and the rollback script. Those tests do not execute PostgreSQL DDL. No production SQL, database permission, customer data, or deployment was changed.

