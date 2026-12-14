# Production database backup and restore gate

This runbook is a release-control document. It does not run SQL, create a backup, or change production.

## Required evidence before any production DDL or data migration

- [ ] Record the production project reference, database engine/version, and the exact migration commit.
- [ ] Export a fresh database backup using the Supabase Dashboard's supported backup/export process. Record its timestamp, size, and operator. Keep the artifact in the approved private storage location; never commit it.
- [ ] Confirm the export completed successfully and that the artifact is non-empty and retrievable by an authorized operator.
- [ ] Restore the backup into an isolated local Postgres/Supabase environment or an already-approved non-production database. Do not create a billable project without owner approval.
- [ ] Confirm restore completion without errors. Record Postgres version and restore logs.
- [ ] Run schema inventory checks on the restored copy: tables, columns, constraints, indexes, RLS enabled state, policies, functions, triggers, grants, and migration ledger.
- [ ] Run application smoke tests against the restored copy using test accounts and synthetic records only. Verify login, staff scope, lead CRUD, follow-up creation, notification read state, and partner access as applicable.
- [ ] Compare the restored schema and migration ledger with the expected source commit. Investigate drift; do not assume an empty migration ledger means the database is empty or safe to initialize.
- [ ] Record who verified the restore, the evidence location, and the verification date.
- [ ] Obtain explicit owner approval for the specific production migration batch and maintenance window.

## Migration execution controls

1. Review the exact SQL diff and its rollback/forward-recovery plan.
2. Prefer additive, transactional changes. Identify non-transactional operations and lock impact separately.
3. Apply one reviewed migration batch only after all backup/restore checks above pass.
4. Verify the migration ledger, schema, RLS policies/grants, and application smoke tests immediately after execution.
5. Stop on any unexpected result. Do not automatically retry non-idempotent SQL.
6. Keep the backup and execution evidence according to the company's retention policy.

## Current CRM release note

The live project audit on 2026-12-08 returned an empty Supabase migration ledger while the production project was ACTIVE_HEALTHY. This is a reconciliation blocker, not proof that production has no schema or data. The live security advisor also reported exposed SECURITY DEFINER functions. Do not apply the notification/RLS migration PRs until the actual schema, function signatures, grants, and policies have been reconciled and the owner has approved the change.

## Evidence template

- Project reference:
- Database engine/version:
- Backup timestamp and artifact location:
- Backup size/checksum:
- Restore target (non-production):
- Restore result/log location:
- Schema and migration-ledger comparison:
- Smoke-test results:
- Reviewer:
- Owner approval reference/date:
