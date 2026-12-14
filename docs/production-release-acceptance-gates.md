# S.R. Developers CRM — Production Release Acceptance Gates

This checklist separates source/CI evidence from live production certification. A green workflow is not proof that a user-facing feature works in production.

## Release rules

- Do not merge a release PR until its checks and owner review are complete.
- Do not run production SQL or migrations until a restorable backup has been demonstrated and the owner approves the exact migration.
- Do not deploy Edge Functions as a bulk action for a single-function fix.
- Keep Supabase service-role keys, Firebase service-account JSON, Android keystores, passwords, and webhook secrets in approved secret stores only. Never paste them into issues, PRs, chat, or logs.
- Do not mark a feature complete from source inspection alone. Record the test environment, timestamp, result, and evidence for each live test.
- Paid AI features and outbound email reports are deferred; they are not core release gates.

## Workstream acceptance gates

### 1. Staff ID duplicate-request handling
- [ ] Review the pending-request reuse change and its unique-conflict handling.
- [ ] Run the relevant automated tests.
- [ ] In a non-production/test account, submit the same staff request twice and confirm exactly one pending request is reused.
- [ ] Confirm approval creates exactly one Auth user/profile and one employee code.
- [ ] Confirm failures are visible and do not create partial duplicate records.

### 2. Admin staff password reset
- [ ] Confirm browser OPTIONS preflight succeeds from the official CRM origin and approved Capacitor origins.
- [ ] Confirm the client sends the current Admin bearer token.
- [ ] Confirm the Function validates the token and an active Admin profile itself.
- [ ] Confirm Admin targets and inactive staff targets are rejected.
- [ ] Confirm a successful response is handled only once and the temporary password is not written to logs or persistent browser storage.
- [ ] Test one designated non-production staff account end-to-end before production use.

### 3. Follow-up notifications
- [ ] Run notification RPC authorization and direct follow-up regression workflows.
- [ ] Verify the correct recipient, lead, follow-up event, and deduplication key.
- [ ] Verify unauthorized roles cannot enumerate or send notifications for unrelated users.
- [ ] Verify delivery on a real signed-in device and confirm read/unread state synchronizes.
- [ ] Do not apply notification migrations to production until backup/restore and migration reconciliation are approved.

### 4. Deployment safety
- [ ] Confirm production deployment is manual-only and protected by environment reviewers.
- [ ] Require an explicit function allowlist; never deploy every function for a single-function repair.
- [ ] Pin the Supabase CLI version.
- [ ] Fail fast when the deployment token is missing; never print token values.
- [ ] Record deployed function name, version, source commit, and post-deploy smoke-test result.
- [ ] Confirm no unrelated Functions changed during a focused deployment.

### 5. FCM push notifications
- [ ] Confirm Firebase project and Android package name match the app.
- [ ] Confirm device registration stores tokens securely and rejects unauthenticated callers.
- [ ] Confirm delivery Function authenticates and authorizes the initiating event.
- [ ] Confirm secrets are stored only in Supabase/GitHub secret stores.
- [ ] Test registration, foreground delivery, background delivery, token refresh, logout/token invalidation, and duplicate suppression on a real device.
- [ ] Record delivery evidence without exposing tokens or service-account data.

### 6. WhatsApp / TimelinesAI integration
- [ ] Verify webhook secret/header comparison uses constant-time comparison where practical.
- [ ] Reject missing/invalid signatures and malformed payloads.
- [ ] Verify event idempotency and replay handling.
- [ ] Confirm lead mapping and duplicate prevention in a test workspace.
- [ ] Test one inbound and one outbound event without exposing webhook credentials.
- [ ] Confirm failure handling and retry behavior.

### 7. Signed Android APK
- [ ] Confirm Firebase JSON matches package `in.srdevelopers.crm`.
- [ ] Confirm keystore, alias, and passwords are present as GitHub Actions secrets; never commit them.
- [ ] Build the signed release artifact from the reviewed commit.
- [ ] Verify APK signature and package identity.
- [ ] Install on a clean test device; verify Admin/staff login, cloud sync, notifications, and logout.
- [ ] Confirm the artifact checksum and source commit are recorded.

### 8. Database backup and restore
- [ ] Capture a timestamped backup using the approved Supabase process.
- [ ] Restore it into an isolated non-production project.
- [ ] Verify schema, migration history, row counts for critical tables, and auth/profile relationships.
- [ ] Reconcile repository migrations against the live schema; document drift before proposing SQL.
- [ ] Review RLS policies, grants, views, and SECURITY DEFINER function execute privileges.
- [ ] Obtain owner approval for each exact production migration; no approval is implied by this checklist.

## Release sign-off record

For each gate, record: owner, source PR/commit, CI run URL, environment, test date/time (IST), expected result, observed result, and evidence link. Use one of: `NOT STARTED`, `SOURCE REVIEWED`, `CI PASSED`, `STAGING VERIFIED`, `PRODUCTION VERIFIED`. Never skip directly from source review to production verified.
