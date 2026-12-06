# S.R. Developers CRM — Full Improvement Roadmap

**Owner priority:** All CRM improvements; prefer free/open-source/native options first. Any paid service, API, billing change, production deployment, production database mutation, secret rotation, or PR merge requires separate owner approval.

## Delivery principles

- Keep the existing GitHub + Supabase + Android architecture unless evidence supports a change.
- Prefer native Supabase, PostgreSQL, GitHub Actions, Android/FCM, and deterministic in-app workflows before adding third-party services.
- Do not send customer/staff PII, identity documents, payment information, or confidential CRM data to free-tier AI providers.
- Treat source/CI success separately from production and real-device certification.
- Use small reviewable PRs with regression tests; do not merge or deploy automatically.
- Reconcile migration history and prove backup/restore before any production schema change.

## Workstreams and acceptance criteria

### 0. Production safety and security — P0
- Reconcile live schema against migration files and migration ledger.
- Verify backup creation and a restore rehearsal in a non-production environment.
- Review every SECURITY DEFINER function grant; remove unintended anon/authenticated execution only after checking callers and tests.
- Review RLS policies for least privilege, role boundaries, and duplicate permissive access.
- Enable leaked-password protection after owner/admin configuration and test login behavior.
- Make Edge Function deployment manual-only, narrow the allowlist, and require protected-environment reviewers.
- Keep secrets in GitHub/Supabase secret stores; never put values in issues, code, or chat.

**Acceptance:** reviewed security findings, regression tests green, backup/restore evidence, protected deployment gate verified, no unintended public execution.

### 1. Lead lifecycle — P0
- Lead capture, duplicate detection, source attribution, and ownership assignment.
- Lead status pipeline with immutable activity history.
- Follow-up scheduling, due/overdue queue, call outcome, next action, and escalation.
- Site-visit scheduling and outcome tracking.

**Acceptance:** role-scoped create/read/update flows, duplicate and assignment tests, complete audit trail, reminder idempotency.

### 2. Property inventory and booking — P1
- Project/phase/sector/block/plot or unit inventory.
- Availability states: available, hold, booked, sold, cancelled.
- Prevent double booking with database constraints/transactions.
- Booking documents checklist and approval trail.

**Acceptance:** concurrency test prevents double allocation; status transitions are audited; inventory totals reconcile.

### 3. Payments and partner commissions — P1
- Customer ledger, installment schedule, receipts, outstanding balances, and reconciliation.
- Broker/partner attribution, commission rules, approval and payout status.
- Role-restricted financial visibility and export.

**Acceptance:** ledger totals reconcile; no client-side authority over financial totals; access tests pass.

### 4. Staff, teams, attendance — P1
- Admin, manager, team leader, sales executive, and broker permission matrix.
- Employee ID lifecycle, attendance, leave, targets, team assignment, and audit log.
- Support requested planning scale of 300 staff and 250 teams.

**Acceptance:** role-by-role access tests; load tests at target scale; no cross-team data leakage.

### 5. Notifications and reminders — P1
- In-app notification inbox and event notifications.
- Due/overdue follow-up scheduler with deduplication and retry policy.
- Push device registration, token lifecycle, and FCM delivery only after private credentials and real-device tests.
- Respect quiet hours and user preferences; prevent notification storms.

**Acceptance:** idempotent events, tested retries, foreground/background device tests, delivery/error telemetry.

### 6. Integrations — P2
- Verify TimelinesAI webhook authentication, replay protection, and delivery logs.
- Add social lead capture only through supported and authorized APIs/webhooks.
- Provide CSV/manual import fallback when free integrations are unavailable.

**Acceptance:** signed/authenticated webhook tests, replay tests, field mapping, error queue, no unsupported scraping.

### 7. Analytics and scale — P2
- Dashboards for lead funnel, follow-up compliance, visits, bookings, collections, commissions, and team performance.
- Query/index improvements based on query plans and workload evidence.
- Load, backup, restore, and sync testing.

**Acceptance:** KPI definitions documented; query plan evidence; 300-staff/250-team load tests; restore rehearsal.

### 8. Free-first assistant features — P3
- Deterministic lead priority, message templates, daily work planner, and report summaries.
- Keep external AI disabled by default; free-tier provider activation is optional and separately approved.
- Never submit sensitive CRM records to free-tier AI services.

**Acceptance:** useful core features work without provider API keys; sensitive fields are excluded; provider use is opt-in and bounded.

## Current audit baseline (6 Dec 2026; read-only)
- Supabase project reported ACTIVE_HEALTHY; PostgreSQL 17.11.
- 18 public tables; RLS enabled on 18/18; 38 public policies.
- Migration inventory returned zero entries; this is a reconciliation blocker, not proof no schema changes exist.
- 10 Edge Functions reported ACTIVE; push registration/delivery functions were not in the live function inventory.
- Advisor findings included 16 SECURITY DEFINER functions with anon execution and 16 with authenticated execution, 24 unindexed foreign keys, RLS init-plan findings, 4 multiple-permissive-policy findings, and leaked-password protection disabled.
- Deployment workflow on main still had a push trigger and a broad allowlist at audit time. Existing PRs #11 and #13 address manual deployment gating and allowlist narrowing; review their latest CI and branch relationship before merge.

## Release gates
1. Migration/schema reconciliation complete.
2. Backup and restore rehearsal verified.
3. Security grants/RLS reviewed and tested.
4. Deployment gate and protected environment reviewers verified.
5. Critical user journeys tested for every role.
6. Android signed release build verified.
7. FCM and webhook real-device/live integration tests passed.
8. Scale and sync tests passed.
9. Owner approval for production deployment and any paid activation.

## Explicitly out of scope without approval
- Merging PRs, applying production SQL/migrations, deploying production Edge Functions, mutating production/customer/staff records, changing secrets/credentials, enabling paid billing/services, or enabling external AI provider calls.
