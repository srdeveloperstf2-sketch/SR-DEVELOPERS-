# S.R. Developers CRM — Release Readiness Audit and Repair Plan

Reviewed: 13 December 2026  
Repository: `srdeveloperstf2-sketch/SR-DEVELOPERS-`  
Production Supabase project: `amzqgvyslzvhcilawunc`

## Release decision

**Not certified for production release.** The six CRM refresh/session regressions and the non-reloading cloud refresh control are fixed through PR #54 code commit `ee0c43152e2d1b99d7fe221d4c208683fd6c3c00`. Local tests pass 34/34, and GitHub PR validation run [#49110860955](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49110860955) passed. Production remains blocked by unsafe live database grants, missing backup/restore evidence, unverified credentials, untested roles/integrations, and unmeasured scale.

This audit made no production database changes, deployments, account changes, or customer-data changes. The synced project `sources/` directory was treated as read-only.

## Code and CI findings

- PR #54 is open and mergeable. Its code-fix series ends at commit `ee0c43152e2d1b99d7fe221d4c208683fd6c3c00` and comprises three reviewable commits. Run [#49110860955](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49110860955) completed successfully: JavaScript syntax checks and all 34 regression tests passed. The older run #49101552859 failed six cases before these fixes.
- PR #51 is open and mergeable. PR #47 is a draft overlapping session/refresh work. PR #2 is open and non-mergeable. PR #52 is a narrower draft hardening proposal and is mergeable, but its latest observed validation run [#49089597216](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49089597216) failed the six older refresh/session cases. PR #9 removes outbound email reports and is non-mergeable; PRs #48 and #50 are drafts that propose permanently disabling Admin archive restore; #50 also includes destructive child cleanup. Those PRs conflict with required email-report functionality, Admin recovery, or the no-data-deletion constraint and must not be merged under the current requirements. PR #55 is also an open draft; it has not replaced PR #54.
- PR #2, [Security: revoke RLS-bypassing table privileges](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/pull/2), has a proposed source migration but is unmerged. Review its grants against the current live catalog and apply only after an encrypted backup and rollback plan are verified.

## Local verification

- Local `node --check` passed for `app.js`, `cloud-sync.js`, `auth.js`, `notifications.js`, `staff-control.js`, `push-client.js`, `crm-refresh.js`, and `fcm-config-status.js`; the GitHub check ran these same syntax checks.
- `node --test`: 34 passed, 0 failed, including runtime checks for role visibility, archived-lead suppression, preservation of a local edit during refresh, server updates during refresh, status UI, and Android asset packaging. GitHub PR validation ran the same test glob and passed all 34.
- `git diff --check`: pass.
- Local signed Android build, installation, and live Supabase integration tests were not run; production signing credentials and a real test device are not available in this workspace.

## Live database and security

- Supabase project status: `ACTIVE_HEALTHY`; PostgreSQL 17.11. All 20 public tables report RLS enabled.
- A catalog permission check returned `TRUNCATE=true` for both `anon` and `authenticated` on 17 public tables and the `employee_activity_summary` view. Tables include CRM records, leads, profiles, bookings, follow-ups, attendance, partners, and staff signup requests. `TRUNCATE` is not constrained by row-level policies. Do not run a destructive proof; remove only confirmed excess grants through a reviewed migration.
- The same query returned `TRUNCATE=false` for `crm_deleted_records`, `crm_record_tombstones`, and `employee_login_rate_limits`.
- The live migration ledger has five entries, while the repository contains more SQL scripts. Reconcile the schema and migration ledger before applying any SQL; do not rerun one-time setup scripts.
- Supabase checks also report disabled leaked-password protection, RLS policy performance warnings, callable `SECURITY DEFINER` functions, multiple permissive policies, unindexed foreign keys, and unused indexes. `employee_login_rate_limits` has RLS enabled with no API policy and no anon/authenticated SELECT grant; it is fail-closed and should remain so unless a reviewed need is established.
- The encrypted-backup workflow is configured to run daily and requires `SUPABASE_DB_URL` and `BACKUP_ENCRYPTION_PASSPHRASE`. A recent successful backup artifact and a restore drill were not verified in this audit.

## Feature and integration status

| Area | Current evidence | Release status |
| --- | --- | --- |
| Login/session and manual refresh | Source fixes plus 31 passing local tests | Code verified; live role/account acceptance pending |
| Role permissions and 300-employee capacity | Role-aware source and RLS exist; no 300-user load test | Pending |
| Leads, imports, assignment, duplicate checks, follow-ups, archive recovery | Existing app/source present; no controlled end-to-end production-safe test performed | Pending |
| Broker, attendance, leave, reports, planner, inventory | Existing app/source present; workflows not tested with authorized test accounts | Pending |
| Project/company directory | PR #51 adds the directory; project/legal/inventory claims were not independently certified | Review PR and source data before merge |
| Firebase/FCM | Android release workflow requires `GOOGLE_SERVICES_JSON_BASE64` matching `in.srdevelopers.crm`; secret value and real-device delivery not verified | Pending |
| TimelinesAI/WhatsApp | A `timelinesai-webhook` function is deployed and tracked source exists; authentication, deduplication, delivery, retry, and real webhook round trip were not tested | Pending |
| Android | Package ID `in.srdevelopers.crm`, app name `S.R. DEVELOPERS CRM`, version `1.0.0`; Android project is generated by Actions | Debug build evidence is historical; current signed build and device acceptance pending |
| Email reports | Morning 08:30 and evening 19:00 IST schedules are configured. Latest scheduled workflow reports its send step as successful; inbox delivery was not independently confirmed. | Partially verified |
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

## Phase 2 live audit — 13 December 2026

All database checks below were read-only catalog/aggregate queries against the active Supabase project. No production SQL, grants, policies, records, Edge Functions, or Storage settings were changed.

### Database security inventory

- Current catalog: PostgreSQL 17.11, 20/20 public tables with RLS enabled, 40 public RLS policies, one `employee_activity_summary` view, 21 public functions, and seven public triggers. Ten Storage tables have RLS enabled; there are **zero Storage buckets and zero Storage RLS policies**. The existing `project_media_storage_migration.sql` is not in the five-entry live migration ledger. The file-upload UI therefore has no live bucket to use. Its proposed bucket is public-read and lets any active staff role update/delete project media, so its policy scope needs review before use.
- The `employee_activity_summary` view has `security_invoker=true`; authenticated can SELECT and anon cannot. Its direct `TRUNCATE` grant is ineffective on a view, but remains an unwanted catalog grant that should be revoked.
- Direct ACL audit: anon and authenticated each have `TRUNCATE`, `MAINTAIN`, `TRIGGER`, and `REFERENCES` on 17 public tables plus the view: **144 grants total**. `pg_default_acl` also contains **40 future table privilege entries** and **8 future function EXECUTE entries** for anon/authenticated across public, storage, graphql, and graphql_public owner/schema scopes.
- PR #52’s narrower, reversible source migration was compared against the live snapshot: the exact 18 relation names, 144 direct ACL entries, owner `postgres`, zero grantor/grant-option drift, and 16 public-schema default entries under `postgres`/`supabase_admin` match its guards. Its rollback intentionally restores the unsafe grants. PR #52 is still draft/source-only; the migration was not run. Prefer its narrow public-schema scope over combining it with PR #2’s broader changes, and apply neither without the verified backup and explicit approval.
- All 21 public functions are `SECURITY DEFINER`; none is executable by anon, while ten remain callable by authenticated. Those ten are eight active-profile/RLS helpers plus `archive_crm_record` and `restore_crm_record`. Archive stores payload in the Admin-only `crm_deleted_records` table, and the restore function checks `is_admin()`. Tombstone IDs are readable by authenticated staff to suppress stale local leads; the archived payload remains Admin-only. The active `employee_login_rate_limits` table is not readable through anon/authenticated APIs.
- Current roles are only `admin`, `manager`, `team_leader`, and `sales_executive`. Branch Head and Super Admin are not present in the live profile role constraint. No isolated role test accounts were available, so role isolation has not been acceptance-tested against live RLS.
- The live Security Advisor reports: leaked-password protection disabled (1); auth-function RLS init-plan warnings (23); authenticated-callable SECURITY DEFINER functions (10); multiple permissive policy groups (4); unindexed foreign keys (24); unused indexes (12); and one RLS-enabled table with no policy (`employee_login_rate_limits`, intentionally fail-closed).
- The deployed Edge inventory has 11 active functions. `admin-reset-all-staff-logins` is still live at version 6 and its deployed source resets passwords and renumbers employee IDs for all non-admin staff. Open PR #2 proposes an inert 410 handler and security hardening, but PR #2 is conflicted, unmerged, and not deployed. Do not invoke the live bulk reset function. Five active deployed functions (`smooth-handler`/“S.R. DEVELOPERS”, `srd-openai-assistant`, `admin-huda-bulk-import`, `swift-processor`, `crm-daily-reports`) have no source directory in this repository; four repository functions are not in the live function inventory. Source/deployment parity must be restored before certification.
- A tracked-source scan found no service-role credential reference in frontend JavaScript/HTML/CSS (only a warning comment and test assertion), no hardcoded key pattern, and no dynamic SQL/eval pattern in the reviewed Edge handlers. This is static inspection, not a penetration test. Some deployed functions are not tracked, so their complete change history and review cannot be verified here.

### Deleted-lead policy and conflicting changes

- Live archive and restore functions are protected by role checks. Only active Admin can read archived payloads or restore a lead; normal reads use active `crm_records` rows and tombstones. The tombstone table is in the Realtime publication and has authenticated access to record IDs only.
- PR #48 and PR #50 remove the restore RPC/grants; PR #50 also drops the function and adds a one-time `DELETE` of child CRM rows. These changes violate the required Admin recovery and no-data-deletion constraints. Keep Admin recovery intact and do not merge these PRs without a revised, explicitly approved design.

### Cloud sync and Realtime

- The local changes now connect the CRM Refresh button to the incremental `srCloudRefresh()` path, preserve local edits changed during a refresh, expose network Online/Offline and per-user last-successful-sync time, and keep the Firebase status asset disabled by default. The Android release workflow turns FCM on only after validating the company Firebase JSON for the app package. The refresh does not reload the page.
- The live Realtime publication contains `admin_notifications` and `crm_record_tombstones`, but not `crm_records`; normal lead edits are not pushed to other clients in realtime. The manual incremental refresh is code-tested locally, not against signed-in live users.
- Login loads the first 250 cloud records and then continues paging all accessible `crm_records` in the background. The lead search is debounced 180 ms but filters the client cache; it is not a server-side paginated search. This does not meet the goal of avoiding a full history download on every new login.

### Performance measurements and scale limit

- Live aggregate at audit time: 16,601 `crm_records`, 18 active profiles, 10 legacy `leads`, and 0 `followups` rows. This is a small current user population, not a 300-employee load test.
- `pg_stat_statements` statistics since reset on 14 November 2026 show the PostgREST `crm_records` page query at 6,177 calls, **1,428 ms mean / 7,987 ms max**; the related count wrapper at 6,140 calls, **1,619 ms mean / 7,994 ms max**. These are cumulative observed database execution times, not a controlled 300-user test or client end-to-end latency; p95 was unavailable. They identify paging/count work as a bottleneck to optimize.
- No concurrent-user test, login latency test with role accounts, server-side search benchmark, or controlled load test was run. Do not claim 300-user capacity. The next performance work needs scoped server pagination/search and measured RLS/index plans in an isolated environment before changing live indexes or queries.

### Notifications and webhook

- The live Edge inventory does not contain `register-push-device` or `deliver-crm-push`; the public schema has no push-token or push-job tables. Repository code and tests exist, but production FCM token registration, delivery, retry, and device behavior are not deployed or tested. Firebase secrets/configuration were not inspected or changed.
- `timelinesai-webhook` is active at version 9 with platform JWT verification disabled and shared-secret handling in function code. Its tracked source still accepts a legacy query-string secret as well as the header; query secrets can enter URL logs. Deduplication is stored in a lead JSON history and is not atomic across concurrent retries. No authorized provider test event, retry, or duplicate-delivery round trip was run.

### Current blockers and next actions

1. Company owner configures `SUPABASE_DB_URL` and backup encryption passphrase through the repository’s protected Actions secret settings; run the encrypted backup, verify its checksum/decryption, and complete a restore drill in a non-production project.
2. After the restore drill, complete independent review of PR #52, preserve DML/RLS and the Admin restore function, then obtain explicit owner approval before applying its narrow ACL migration. Enable leaked-password protection in Supabase Auth. Do not combine it with PR #2’s broader grant/function/default changes.
3. Owner provisions isolated Admin/Manager/Team Leader/Sales Executive test accounts and an isolated load-test project; define Branch Head/Super Admin semantics before adding those roles.
4. Owner aligns deployed Edge Functions with tracked source, disables the live bulk-reset endpoint through the reviewed manual deployment, migrates TimelinesAI to header-only authentication, and supplies an authorized test event.
5. Owner supplies company Firebase configuration through protected secrets, deploys the reviewed FCM schema/functions only after backup approval, and provides an Android device for push acceptance tests.
6. Replace full-history startup hydration with server-side scoped pagination/search; then measure login, dashboard, assignment, search, follow-up latency and concurrent load before claiming a 300-employee target.

No production deployment, migration, permission change, data deletion, device test, or Google Play submission was performed.


### Archived-lead child RLS guard draft — 14 December 2026

- Read-only review found that the existing permissive `crm_records_read_scope` policy does not hide child activity whose parent lead is tombstoned. The fresh 09:22 UTC aggregate and orphan details are recorded in the next section; they supersede the earlier 661-row estimate.
- The draft migration adds restrictive row filters while preserving the existing role-scoped access rules and Admin archive/restore path. It validates all supported child-parent references and checks expected policies/helpers before changing schema; it aborts when references are unresolved. The current orphan must be classified first. Rollback removes only the added guard objects.
- PR #60 is open and draft on `security/archived-lead-child-rls-20261214` at `dc07788842960862462213c8d6a5e8d9bc08b76a`. Latest Actions run [#49254724152](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49254724152) passed 39 tests, 0 failed. Tests validate source/static migration guards only; they do not execute SQL or prove live role authorization.
- No production SQL, grant, record, deployment, or credential was changed. Do not apply the migration before the unresolved orphan is classified, encrypted backup and non-production restore are verified, independent SQL review and role tests pass, and the company owner explicitly approves.

### Fresh archived-child and grant revalidation — 14 December 2026, 09:22 UTC

This read-only snapshot supersedes the earlier 661-row estimate. It counted 733 child rows: 667 call logs (650 archived-payload/tombstone, 16 active-parent, 1 unresolved orphan), 58 follow-ups (28 archived-payload/tombstone, 9 tombstone-only, 21 active-parent), 7 visits (4 archived-payload/tombstone, 1 tombstone-only, 2 active-parent), and 1 active-parent booking. Totals: 692 rows reference tombstoned leads; 682 have archived lead payloads, 10 have tombstones only, 40 reference active leads, 1 call log has an unresolved valid UUID parent, and 0 references are missing or malformed. No child row was deleted or changed. Counts are a live snapshot and must be rechecked before any future migration.

The PR #60 migration draft now checks each supported parent key, rejects conflicting/malformed/missing references, verifies the expected live read-policy shape and required RPC/helpers, and aborts on unresolved orphans. The currently observed orphan makes the migration preflight abort; owner classification is needed. Four restrictive policies are additive to the existing permissive CRM policies. Direct hard deletion of leads and archived children is blocked, including for Admin; the existing soft-delete/Admin restore RPC remains untouched. Rollback removes only the new policies/helper. No SQL has been run against production.

Fresh direct ACL inventory: anon and authenticated each have MAINTAIN, REFERENCES, TRIGGER, and TRUNCATE from postgres on the same 18 public relations (17 tables plus employee_activity_summary), 144 explicit grants total. Default ACLs add those four privileges for both API roles across graphql and graphql_public owned by supabase_admin, public owned by postgres and supabase_admin, and storage owned by postgres (40 default ACL entries). No ACL was changed; PR #52 remains a draft requiring exact dependency review and non-production validation.

Current Supabase warnings include leaked-password protection disabled and 23 RLS auth init-plan performance findings. The connected project has no development branches. The latest PR #60 CI run [#49254724152](https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49254724152) passed 39 tests, 0 failed. These checks are source/static tests; SQL behavior and role authorization have not been executed in PostgreSQL.

## Final closure snapshot — 14 December 2026

### Repository, PR and CI

- GitHub lists 49 open PRs. PR #54 targets `main`; PRs #56, #57, #59, and #60 build on its feature branch; PR #61 is based on PR #57. PR #60 and #61 are draft and mergeable, but neither is merged. The repo has other open PRs outside this focused review; the reviewed high-risk items are recorded below.
- PR #60 head `dc07788842960862462213c8d6a5e8d9bc08b76a` passed GitHub Actions run #49254724152 (39/39). PR #61 head `8062d23d8791a754d2f5b7776bad789ddb759be9` has no GitHub Actions run because the validation workflow only triggers for PRs targeting `main` or `feature/premium-crm-refresh-300-users`; its Vercel check passed, but the preview is SSO-protected and was not accepted in a browser.
- Current local checkout `node --test`: 50 passed, 0 failed. `node --check` for `app.js`, `cloud-sync.js`, and `sw.js`, and `git diff --check` passed. Expected warning output came from test mocks for cache quota and Realtime absence; no test failed.
- Historical failed runs reviewed: PR #48 run #48939834007 failed six refresh/session checks because its branch lacked the then-current refresh/session behavior and remembered-login field; PR #49 run #48995461598 failed because its delete queue issues a direct `crm_records` DELETE; PR #45 run #48903199871 failed eleven archive/refresh/session checks, including a no-restore assertion that contradicts the required Admin recovery path; PR #52 run #49089597216 failed six older refresh/session checks. These failures do not replace the current 50/50 local result, and PR #49's destructive path must not be merged.

### Archived child records and security

- Latest read-only Supabase snapshot at approximately 09:22 UTC: 733 child records; 692 linked to tombstoned leads (682 with archived lead payload, 10 tombstone-only), 40 linked to active leads, and 1 unresolved valid-UUID orphan. No reference was missing or malformed. No data changed. These counts are a point-in-time snapshot and must be refreshed before migration review.
- PR #60 migration remains unexecuted and its preflight currently aborts on the unresolved orphan. Admin archive/restore remains preserved in the source design. Production RLS role testing remains not performed.
- Direct ACL audit found 144 explicit excess grants: `anon` and `authenticated` each have `MAINTAIN`, `REFERENCES`, `TRIGGER`, and `TRUNCATE` on 17 public tables plus `employee_activity_summary`. `pg_default_acl` also contains 40 future table-privilege entries and 8 future function `EXECUTE` entries across public, storage, graphql, and graphql_public scopes. No grant changed. PR #52 is a narrow draft for public-scope hardening and does not cover all default ACL scopes; PR #2 is broad and conflicted. Neither was applied.
- PR review: PR #48 would physically delete child activity and disable Admin recovery; PR #50 also includes a one-time child DELETE and removes restore; PR #45 asserts there must be no restore path. Keep Admin recovery and data preservation. PR #9 removes scheduled outbound email reports; preserve that feature unless the owner decides otherwise. PR #2 combines broad grants, defaults, functions, and unrelated changes and remains non-mergeable. PR #52 requires independent review and full default-ACL scope reconciliation.

### App, backup and release gates

- PR #61 adds a fail-closed general backup export that waits for verified cloud/archive state and excludes archived leads, child records with archived/missing/malformed/conflicting parent references, and `_restrictedCache`. It does not create a database backup or replace the encrypted Supabase backup/restore gate.
- Existing local artifact directory contains `app-debug.apk` only. No signed release APK or AAB was built or signature-verified. This workspace has Java 17 but no Android SDK, Gradle wrapper, `adb`, generated `android/` project, Firebase JSON, or company keystore. The signed workflow requires `GOOGLE_SERVICES_JSON_BASE64`, `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`; secret values were not read or requested.
- `SUPABASE_DB_URL` and `BACKUP_ENCRYPTION_PASSPHRASE` were not available for a verified encrypted backup; no checksum/decryption or restore drill was performed. No authorized isolated role accounts or non-production database branch were available.
- Admin/Manager/Team Leader/Sales Executive live workflows, employee IDs, lead assignment/duplicates, Admin restore, follow-ups, attendance, leave, inventory, email reports, and responsive UI were not accepted with company test users. Branch Head and Super Admin are not live profile roles.
- Firebase token registration/delivery/retry and real-device foreground/background notification behavior were not tested. TimelinesAI provider end-to-end authentication/retry/concurrent dedup was not tested; the deployed function remains unchanged. No 300-user controlled load test was run; observed query timings in the earlier performance section are not a capacity test. No production deployment, migration, privilege change, data deletion, merge, device test, or Play Store submission was performed.

### Required company-owner actions

1. First, set `SUPABASE_DB_URL` and `BACKUP_ENCRYPTION_PASSPHRASE` in protected GitHub Actions secrets, then run the encrypted backup and verify checksum/decryption and a restore into a separate non-production Supabase project. Do not send secret values in chat.
2. Classify the one unresolved child reference without deleting it and review the 10 tombstone-only records; then authorize independent SQL and role testing before any production permission or RLS migration.
3. Provide isolated role test accounts, a non-production test project, company Firebase JSON and existing company keystore through the secure configuration process, and an Android phone for acceptance testing. Set the next unused Play version code from Play Console.
4. Complete Google Play phone and organization verification from the owner account. Do not submit placeholder values or claim verification until Play Console confirms it.

**Release decision remains: NOT CERTIFIED.** Passing source tests and draft PRs do not satisfy production security, backup, live workflow, device, signing, or owner approval gates.