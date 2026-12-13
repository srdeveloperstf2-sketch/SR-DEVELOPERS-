# S.R. Developers CRM — Release Readiness Audit and Repair Plan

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

