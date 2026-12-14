# Archived Lead Child RLS Guard — Draft Review

## Observed production catalog

A read-only query on 14 December 2026 found one permissive SELECT policy on public.crm_records. It allows active records by Admin, creator, owner, or visible team membership, but does not exclude lead rows that still have tombstones or follow-up, visit, booking, or call records linked to crm_record_tombstones. The tombstone table permits active authenticated staff to read only record IDs and types; the archived payload table remains Admin-only.

## Proposed source change

The draft migration adds four restrictive policies. These are ANDed with the existing permissive scope, so existing ownership and team rules remain in force. They:

- require an active CRM profile for authenticated reads and writes;
- hide lead rows with their own tombstone and child rows linked through lead, lead_id, leadId, or client_id to a tombstoned lead;
- prevent normal users from creating, changing, or deleting activity linked to an archived lead;
- block direct hard deletion of lead rows through the authenticated table API, preserving the existing archive/restore RPC path.

The observed live payload keys for `followup`, `visit`, `booking`, and `call_log` contain the `lead` parent field supported by the guard. The SQL review remains source-level: it has not been installed or exercised with role credentials.

The existing Admin-only crm_deleted_records policy and restore_crm_record function are not changed. Child rows remain stored; restoring the lead removes its tombstone and makes those rows eligible for normal role-scoped access again.

## Reversibility and release gates

- The rollback drops only the four new restrictive policies and their helper function. It does not delete or rewrite records, tombstones, archive payloads, grants, or existing policies.
- The migration has preflight guards for the expected table, RLS, permissive read policy, and owner-run archive function. If the live catalog differs, it aborts.
- Local static regression coverage checks policy shape and rollback scope. This is not a PostgreSQL execution test or live role-acceptance test.
- Do not apply until an encrypted backup has been verified, a non-production restore drill has passed, the migration has independent database review, and the company owner explicitly approves it.
- After approval, test read/insert/update/delete under isolated Admin, Manager, Team Leader, and Sales Executive accounts; confirm Admin archive/restore preserves child history; then recheck all current permissive policies and grants. Production was not changed by this draft.
