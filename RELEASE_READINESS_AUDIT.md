# S.R. Developers CRM — Current Release Readiness Addendum

Reviewed: 13 December 2026. This addendum supersedes any older status or test counts below where they differ.

## Release decision

**Not production-certified.** The six refresh/session regressions pass on PR #51, and this workspace now has additional local duplicate-prevention and assignment tests. Production security, backups, real-role workflows, integrations, signed Android delivery, Play verification, and device acceptance remain open. No production SQL, deployment, data mutation, PR merge, or Play submission was performed.

## Repository, PRs, and CI

- Workspace branch: `fix/crm-release-completion-20261213`, based on the repository's release-fix branch. Local changes are being kept on this branch; no main-branch or other contributor files were overwritten.
- GitHub reports **42 open PRs and 60 branches** after creating the draft security proposal. Main branch protection could not be read by the connected GitHub account (403), so required reviews/checks are unverified.
- [PR #51](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/pull/51) remains open. I added the duplicate guard and three runtime tests on its existing feature branch, preserving its official company/project directory. Latest code validation [49089864875](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49089864875) passed syntax and **34/34** tests at code head `bff23809bfac57200aeb2e20cb226c42313c3ad1`; an audit-only documentation commit followed.
- Draft [PR #52](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/pull/52) holds the narrow guarded security proposal and rollback. Its first CI run [49089597216](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49089597216) failed 6 of 32 tests: the same existing refresh/session regressions missing from `main`; 26 passed. The three proposal-specific migration tests pass locally. Keep #52 draft until the main baseline is resolved and a full green run is available.
- PR #2 remains open and has successful source-regression/Android-debug checks on its earlier head. Its `public_table_privilege_hardening.sql` is broader and not reversible as a unit: it also changes anon/PUBLIC DML, sequence UPDATE, defaults in storage/graphql/graphql_public, and other ACL scopes. Adjacent PR changes include function-default and SECURITY DEFINER grants, booking uniqueness, staff reset behavior, and Android workflow changes. Review each scope separately; do not apply this proposal and PR #2's script together.
- PR #9 remains open and removes the morning/evening email schedule and decommissions both `send-crm-report` and `crm-daily-reports`. The live functions are still active. Keep the reports unless the company explicitly changes that requirement. Latest scheduled run [#56](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49071127140) succeeded; provider acceptance is recorded, but inbox receipt is not independently verified.
- PR #47 is open/draft, with overlapping session, login-hydration, and manual-refresh work. Its latest source validation passed (run `48759124721`). Coordinate with PR #51 so the refresh implementation is reviewed and merged once.
- PR #48 is open/draft and revokes the Admin restore RPC from authenticated/service roles. Its migration also deletes lead-linked child activity. Do not merge while Admin recovery is required. Its latest validation failed 6 of 29 tests; failures include missing refresh UI and the six refresh/session regression tests.
- PR #50 is open/draft and drops `restore_crm_record(uuid)`, so it also disables Admin recovery. Its latest validation [run #86](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49085949971) failed 3 of 54 tests: child activity persistence for tombstoned parents, fail-closed handling of orphan child activity, and stale tombstone suppression during background hydration. Resolve those regressions and preserve the Admin recovery path before considering merge.
- PR #18's webhook source-regression run passed. It is not an end-to-end test against the deployed TimelinesAI endpoint.

## Local code changes and verification

- Added client-side phone normalization for 10-digit Indian numbers and `0`/`+91` prefixes. Lead creation now blocks a duplicate found in the currently loaded cache instead of saving a second row. Added runtime tests for normalization, invalid inputs, duplicate blocking, new leads, and Admin/Manager/Team Leader/Sales Executive assignment boundaries. This change is now on PR #51.
- This client check is not global: Cloud Sync only has the signed-in user's hydrated/visible rows. Live catalog review found 40 duplicate phone groups with 42 excess lead rows among 16,169 lead rows. Do not add a unique index or merge/delete those records until the company owner privately adjudicates the existing groups and approves a server-side prevention design.
- Added a narrow, catalog-guarded, transactional privilege proposal and an explicit rollback script under `supabase/`, with source tests. They have not been run against the database.
- Local `node --test`: **37 passed, 0 failed**. `node --check` passed for all nine workflow-checked JavaScript files; `git diff --check` passed. Node emits the existing module-type warning for ESM test files; it does not fail tests.

## Live Supabase security and backup

- Project `amzqgvyslzvhcilawunc` is `ACTIVE_HEALTHY`, PostgreSQL 17.11. All 20 public tables have RLS enabled. `TRUNCATE` is a table-level privilege outside row-policy checks ([PostgreSQL 17 privilege documentation](https://www.postgresql.org/docs/17/ddl-priv.html)).
- Fresh read-only ACL review found `TRUNCATE`, `MAINTAIN`, `TRIGGER`, and `REFERENCES` directly granted to both `anon` and `authenticated` on these 17 tables: `admin_notifications`, `attendance`, `bookings`, `call_logs`, `channel_partners`, `crm_records`, `followups`, `leads`, `leave_requests`, `partner_commissions`, `partner_leads`, `profiles`, `projects`, `site_visits`, `staff_signup_requests`, `targets`, and `team_messages`. The same four ACL entries per role are present on `employee_activity_summary`: **144 object ACL entries** total; grantor is the object owner `postgres`; none has grant option. Three other public tables have no such direct grants: `crm_deleted_records`, `crm_record_tombstones`, and `employee_login_rate_limits`.
- Public-schema future-table defaults contain **16** corresponding non-DML entries across creators `postgres` and `supabase_admin`, for `anon` and `authenticated`.
- `employee_activity_summary` is a `security_invoker=true` view owned by `postgres`. `anon` has no SELECT; `authenticated` does. Both API roles have the four flagged ACL entries. The proposed migration preserves the SELECT grant and view definition.
- Prepared proposal: [`public_api_non_dml_privilege_hardening.sql`](supabase/public_api_non_dml_privilege_hardening.sql), rollback [`restore_public_api_non_dml_privileges.sql`](supabase/rollback/restore_public_api_non_dml_privileges.sql), and review notes [`PUBLIC_API_PRIVILEGE_HARDENING_REVIEW.md`](supabase/PUBLIC_API_PRIVILEGE_HARDENING_REVIEW.md). It asserts the exact 18-object/144-entry/16-default snapshot, preserves DML/RLS/sequences/functions/data, verifies removal, and provides a guarded rollback. **Source-only; requires independent review and explicit owner approval after backup.**
- The live migration ledger has five entries and has not been reconciled against every repository SQL file. Reconcile before any live SQL.
- Encrypted backup runs [#1](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/48510390896), [#2](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/48765382095), and [#3](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/48964738350) all failed secret validation because `SUPABASE_DB_URL` is missing. No dump, encrypted artifact, integrity verification, or restore drill is evidenced. GitHub tools cannot read or configure repository secrets.
- Backup/restore drill to complete after the owner configures secrets privately: run the backup; confirm the workflow's dump, encryption and upload steps all succeeded; retrieve the encrypted artifact through authorized access; decrypt only in an isolated environment; restore into a disposable Supabase project; verify schema, policies, extensions, object counts and a safe app smoke test; record duration and results; then securely retire the test environment and temporary files. Never test restore on production.

## CRM roles and business workflows

- Local tests cover role helper definitions, role-scoped lead assignment behavior, login formats, employee-ID fields, archive source behavior, and session/refresh logic. They do not replace authenticated acceptance tests.
- No dedicated production test accounts were available for Admin, Manager, Team Leader, and Sales Executive. Employee ID issuance/login, live role visibility, assignment/transfer, lead recovery, duplicate handling, follow-ups, attendance, leave approvals, inventory, reporting, and data access isolation remain **pending live acceptance**. Use test accounts and test records only; preserve archived-lead Admin recovery.
- `employee_login_rate_limits` has RLS with no API policy; keep it fail-closed.

## Firebase, TimelinesAI, Android, and mobile

- Firebase/FCM is source-scaffolded but not active in production. Live read-only checks show `push_device_tokens` and `crm_push_jobs` do not exist, no `deliver-crm-push` cron job exists, and deployed Edge Functions do not include `register-push-device` or `deliver-crm-push`. No real-device token registration, delivery, retry, invalid-token cleanup, or duplicate handling has been verified. `GOOGLE_SERVICES_JSON_BASE64`, FCM service-account setup, and push-dispatch secrets must be configured privately and tested after reviewed migrations/functions are approved.
- TimelinesAI webhook is deployed and active at version 9. Source handles header authentication (with a temporary legacy query-secret fallback), deterministic message IDs, duplicate detection, updates, and 500 responses for retryable failures. PR #18 source tests pass; no authorized live test event, provider retry, or duplicate replay was run. End-to-end verification remains pending.
- Android package: `in.srdevelopers.crm`; app name `S.R. DEVELOPERS CRM`; version `1.0.0`. Latest main debug run [#533](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/48745089970) and signed run [#90](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/48745089940) both stopped at the regression-test step; JavaScript checks passed, but Gradle project creation/build and signing were skipped. No current signed APK/AAB exists. PR #51's latest run is Node validation only.
- The signing/Firebase secret values and ownership cannot be inspected through the connected GitHub account. The company must use its private Actions settings to confirm a company-owned keystore, secure offline backup, alias/passwords and matching Firebase configuration. Do not create a signing key on behalf of the company or expose credentials. After tests pass, build and verify a signed APK/AAB and install on real devices.
- CSS includes responsive breakpoints and local tests cover login/session behavior, but login timing on representative phones, responsive UI, data-security journeys, and real-device critical-path acceptance have not been measured.

## Google Play verification — current requirements checked

- Google Play's current official guidance requires an organization account to provide organization/legal and contact information; D-U-N-S is generally required for organizations (government exceptions and supported-region alternatives are handled by Google). Organization website verification and identity checks precede contact-phone verification. Internal contact phone/email are verified by OTP; public organization developer profiles also require a verified developer email and phone. See [required account information](https://support.google.com/googleplay/android-developer/answer/13628312) and [identity/contact verification](https://support.google.com/googleplay/android-developer/answer/10841920?hl=en).
- No Play Console owner session or organization documents were available, so neither phone nor organization verification is complete or claimed. Owner should use only accurate company legal name/address, D-U-N-S record, official website, E.164 contact phone, and monitored organization email. If verification fails, contact support from the signed-in owner account with developer account ID, legal organization name, D-U-N-S/website verification state, phone country/carrier, attempted SMS/voice method, exact error, timestamp/timezone, and a redacted screenshot. Do not include OTPs, passwords, or signing secrets; do not submit placeholders.

## Company owner's exact next action

Privately add the verified production database connection string as the GitHub Actions `SUPABASE_DB_URL` secret (and confirm `BACKUP_ENCRYPTION_PASSPHRASE` is present and meets the workflow's 24-character minimum) under repository **Settings → Secrets and variables → Actions**. Then run the encrypted-backup workflow and complete the isolated restore drill above. Until a restorable backup is evidenced, the production security migration must remain unapplied.

---

# Historical release audit and repair plan

Reviewed: 13 December 2026  
Repository: `srdeveloperstf2-sketch/SR-DEVELOPERS-`  
Production Supabase project: `amzqgvyslzvhcilawunc`

## Release decision

**Not certified for production release.** The six CRM refresh/session regressions are fixed in this working branch and pass the local regression suite. Production release remains blocked by a live API-role `TRUNCATE` privilege finding, incomplete backup/restore evidence, missing or unverified release credentials, and untested real-user/device integrations.

This audit made no production database changes, deployments, account changes, or customer-data changes. The synced project `sources/` directory was treated as read-only.

## Code and CI findings

- PR #51 is open at `feature/official-company-project-directory`. Before repair, validation run #80 passed JavaScript syntax checks and failed only at “Run CRM regression tests” ([run #80](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49079005286)). After this follow-up, validation run #85 passed syntax checks and all 31 regression tests ([run #85](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49085729796)).
- Repository inventory returned 41 open pull requests and 59 branches. Besides overlapping refresh work in PR #47 and grant hardening in PR #2, open PRs #48 and #50 propose disabling archived-lead restore, while PR #9 proposes removing email reports. PRs #26 and #27 cover AI expansion that the 6 December scope decision deferred. Review these scope conflicts before merging; this release requires Admin recovery and the existing report schedule, and does not include the deferred AI work.
- The affected CRM code paths are in `app.js`, `auth.js`, `cloud-sync.js`, and `index.html`. Changes in this branch address the six reported cases: staff refresh, visibility/tombstones, in-flight local edits, refresh status/retry, transient cloud failure, and identifier-only remembered login.
- The existing open PR #47 already covers overlapping session and refresh work. Coordinate its review with the fix PR so the same behavior is not merged twice.
- PR #2, [Security: revoke RLS-bypassing table privileges](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/pull/2), has a proposed source migration but is unmerged. Review its grants against the current live catalog and apply only after an encrypted backup and rollback plan are verified.
- The GitHub connection returned HTTP 403 for the main-branch protection endpoint. Main was not changed, but its required reviews/status checks could not be independently confirmed.

## Local verification

- `node --check app.js`, `node --check cloud-sync.js`, and `node --check auth.js`: pass.
- `node --test`: 31 passed, 0 failed, including runtime checks for staff visibility, archived-lead suppression, preservation of a local edit during refresh, and a server update arriving during refresh.
- `git diff --check`: pass.
- Local signed Android build, installation, and live Supabase integration tests were not run; production signing credentials and a real test device are not available in this workspace.

## Live database and security

- Supabase project status: `ACTIVE_HEALTHY`; PostgreSQL 17.11. All 20 public tables report RLS enabled.
- A catalog permission check returned `TRUNCATE=true` for both `anon` and `authenticated` on 17 public tables and the `employee_activity_summary` view. Tables include CRM records, leads, profiles, bookings, follow-ups, attendance, partners, and staff signup requests. `TRUNCATE` is not constrained by row-level policies. Do not run a destructive proof; remove only confirmed excess grants through a reviewed migration.
- The same query returned `TRUNCATE=false` for `crm_deleted_records`, `crm_record_tombstones`, and `employee_login_rate_limits`.
- The live migration ledger has five entries, while the repository contains more SQL scripts. Reconcile the schema and migration ledger before applying any SQL; do not rerun one-time setup scripts.
- Supabase checks also report disabled leaked-password protection, RLS policy performance warnings, callable `SECURITY DEFINER` functions, multiple permissive policies, unindexed foreign keys, and unused indexes. `employee_login_rate_limits` has RLS enabled with no API policy, which is fail-closed and should remain so unless a reviewed need is established.
- The encrypted-backup workflow is configured to run daily and requires `SUPABASE_DB_URL` and `BACKUP_ENCRYPTION_PASSPHRASE`. Latest observed run [48964738350](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/48964738350) failed secret validation because `SUPABASE_DB_URL` is missing; dump, encryption, and artifact upload were skipped. No recent successful backup artifact or restore drill was verified.

## Feature and integration status

| Area | Current evidence | Release status |
| --- | --- | --- |
| Login/session and manual refresh | Source fixes plus 31 passing local tests | Code verified; live role/account acceptance pending |
| Role permissions and 300-employee capacity | Role-aware source and RLS exist; no 300-user load test | Pending |
| Leads, imports, assignment, duplicate checks, follow-ups, archive recovery | Existing app/source present; no controlled end-to-end production-safe test performed | Pending |
| Broker, attendance, leave, reports, planner, inventory | Existing app/source present; workflows not tested with authorized test accounts | Pending |
| Project/company directory | PR #51 includes all ten requested project/location names; project/legal/inventory claims were not independently certified | Review PR and source data before merge |
| Firebase/FCM | Android release workflow requires `GOOGLE_SERVICES_JSON_BASE64` matching `in.srdevelopers.crm`; secret value and real-device delivery not verified | Pending |
| TimelinesAI/WhatsApp | A `timelinesai-webhook` function is deployed and tracked source exists; authentication, deduplication, delivery, retry, and real webhook round trip were not tested | Pending |
| Android | Package ID `in.srdevelopers.crm`, app name `S.R. DEVELOPERS CRM`, version `1.0.0`; Android project is generated by Actions. Latest main [debug](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/48745089970) and [signed](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/48745089940) runs failed at the regression-test step before APK build; a [10 Dec debug build](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/48459628110) succeeded. | Current CRM tests pass on PR #51; no new APK, signed build, or device acceptance yet |
| Email reports | Morning 08:30 and evening 19:00 IST schedules are configured. Latest report call returned `ok: true` and a Resend message ID; inbox receipt was not independently confirmed. | Send request accepted; receipt pending |
| Google Play phone/account verification | Account owner must verify through Play Console; no OTP or account changes were attempted | Owner and Google Support action pending |

## Repair and release sequence

1. Review the refresh/session code changes and run PR CI. Coordinate overlapping scope with PR #47 and PR #51.
2. Take and verify an encrypted Supabase backup, then perform a restore drill outside production.
3. Reconcile live tables, policies, grants, functions, and migration history with source. Review the open PR #2 grant-hardening migration; preserve RLS and existing DML behavior, and make a reviewed additive grant correction.
4. Re-run Supabase security checks and authenticated/anonymous permission tests. Confirm the Admin, Manager, Team Leader, and Sales Executive visibility matrix with test accounts.
5. Run controlled CRM acceptance tests for login, employee IDs, imports, lead assignment/transfer, duplicate phone handling, follow-ups, archive/recovery, partners/commissions, attendance/leave, reports/planner, inventory, and responsive layouts. Use test records only.
6. Confirm Firebase project/package alignment, token registration/revocation, secure storage, background delivery, and a push on a real Android device. Validate TimelinesAI webhook authentication, duplicate handling, retry, and an end-to-end test event.
7. Verify email reports in the authorized company inbox and confirm sender-domain authentication and escalation behavior.
8. Add company-controlled Firebase and Android signing secrets privately. Build the signed APK, verify its signature, install it, and test login/sync on a real device. Produce an AAB only if the release pipeline is updated to build and validate one.
9. Have the Play Console account owner complete phone and organization verification, then run the Play Console internal testing checklist. Do not distribute or deploy until all gates pass.

## Google Play phone verification checklist

- In Play Console, open **Manage account → Account details → Contact details → How Google contacts you** (the exact labels may vary by the current console interface).
- Enter the number in international/E.164 format: `+91` followed by the organization’s complete number. Select SMS or automated voice call and enter the six-digit code in Play Console.
- If SMS is delayed, try voice call. Check signal and normal SMS/call reception, try again later if the carrier network is degraded, and ask the carrier whether Google verification messages/calls are blocked. Use another organization-controlled number only if the owner can receive the code.
- Keep the legal name/address in the Google payments profile consistent with the organization verification records. For organization verification, Google may request organization registration/address documents and an authorized representative’s ID; submit documents only through Google’s official secure flow.
- If both SMS and voice verification fail, contact Play Console Support from the owner’s signed-in account with the account email, developer account ID, organization name, number in E.164 format, country/carrier, chosen delivery method, attempt timestamps and timezone, exact error text, and a screenshot with any codes or unrelated personal data obscured. Never share an OTP, password, or signing secret with support or in this repository.

## Evidence limits

“Working” in this report means covered by local source/runtime tests or an observed workflow result. It does not mean production acceptance. The six regression cases are verified locally; the broader CRM feature set still needs authorized test accounts, current credentials, backups, device access, inbox access, and Google Play account-owner participation.
