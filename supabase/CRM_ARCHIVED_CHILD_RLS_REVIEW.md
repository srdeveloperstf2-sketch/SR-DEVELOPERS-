# Archived lead child RLS review — 14 December 2026

## Fresh read-only data snapshot

Production queries were read-only. At approximately 09:22 UTC, `public.crm_records` contained 733 follow-up, visit, booking, and call-log rows:

| Type | Total | Tombstone + archived payload | Tombstone only | Active parent | Unresolved orphan | Missing/malformed reference |
|---|---:|---:|---:|---:|---:|---:|
| Call log | 667 | 650 | 0 | 16 | 1 | 0 |
| Follow-up | 58 | 28 | 9 | 21 | 0 | 0 |
| Site visit | 7 | 4 | 1 | 2 | 0 | 0 |
| Booking | 1 | 0 | 0 | 1 | 0 | 0 |
| **Total** | **733** | **682** | **10** | **40** | **1** | **0** |

Thus 692 child rows were linked to tombstoned leads (682 with an archived lead payload and 10 with only a tombstone); one call log has a syntactically valid UUID parent reference with no active lead, tombstone, or archived lead payload. The previous 661 figure is stale. Counts can change as staff create activity; rerun the aggregate immediately before any future migration review. No child records were deleted or changed.

## Live policy combination

The active `crm_records` table has RLS enabled and not forced. Its four permissive policies are:

- SELECT `crm_records_read_scope`: Admin, creator, owner, or visible team.
- INSERT `crm_records_insert_scope`: creator must be the current user and owner must be self, Admin, or in the user's team.
- UPDATE `crm_records_update_scope`: Admin, creator, owner, or visible team, for both existing and new row checks.
- DELETE `crm_records_delete_scope`: Admin or creator.

`crm_record_tombstones_active_read` exposes tombstone IDs/types only to authenticated profiles with a role. `crm_deleted_records_admin_read` is Admin-only. PostgreSQL ORs the applicable permissive policy with any others and ANDs all restrictive policies. The draft therefore adds restrictive checks without replacing the owner/team/creator policies. Admin retains SELECT/INSERT/UPDATE access through the Admin branch; direct deletion of leads and tombstoned child rows is denied even for Admin. The existing soft-delete and Admin restore RPCs remain unchanged.

## Draft guard and rollback

`crm_records_archived_child_rls_guard.sql` is not applied. It checks the expected RLS state, exact read-policy shape, required role helpers, owner-run archive RPC, tombstone-column access, and absence of pre-existing guard objects. It rejects missing/malformed parent references and unresolved orphans before making any DDL change. **The live unresolved orphan currently causes the preflight to abort.** Owner classification is needed before reconsidering the migration; do not delete the row to satisfy the preflight.

The helper checks every supported payload key (`lead`, `lead_id`, `leadId`, `client_id`). Missing/malformed/conflicting references fail closed, and a tombstone on any referenced ID hides the row. The rollback drops only these four policies and this helper. It changes no records, grants, archive payloads, existing policies, or restore functions.

The migration has only static regression coverage in this environment. No PostgreSQL execution, role-account SELECT/INSERT/UPDATE/DELETE test, archive/restore cycle, transfer test, or performance measurement has been run. No development database branch exists, and production was not modified.

## Separate application export issue

The general JSON export previously serialized the entire in-memory `db`, including `_restrictedCache`, which can contain rows hidden from the current employee. A separate draft code change builds an active-lead-only export after cloud sync and removes the restricted cache. It also drops child rows with archived, missing, malformed, or conflicting lead references. Tests use synthetic records and do not exercise a browser session or production role.

## Required next actions

1. Company owner classifies the one orphan without deleting it and reviews the 10 tombstone-only records, including whether Admin needs a dedicated child-history screen.
2. Owner configures encrypted backup secrets through protected GitHub Actions settings; do not send their values in chat.
3. Produce and verify the encrypted backup and restore it to a separate non-production database.
4. Obtain an independent database review and run isolated Admin/Manager/Team Leader/Sales Executive tests for reads, writes, deletes, archive, restore, and transfer.
5. Only then request explicit owner approval for any production migration.

