# S.R. Developers AI Automation — Implementation Roadmap

Status: planning baseline created from the three user-provided reference videos and the current CRM repository audit.
Date: 6 December 2026

## Guiding rules
- Upgrade the existing CRM; do not replace it or reset its data.
- Preserve the existing Admin account, staff records, leads, bookings, payments and audit history.
- Use additive, reviewed database changes only after a verified backup and live schema inventory.
- Never place Supabase service-role keys, signing credentials, API keys or webhook secrets in source code or chat.
- Build in small branches/PRs with regression tests; deploy only after explicit environment readiness and acceptance checks.
- AI must draft/recommend first; no autonomous customer messaging, calling, booking, payment or account changes without approved policy and human confirmation.

## Video-derived workstreams

### A. Sales CRM and lead automation (video 1)
- Lead capture source tracking and deduplication.
- Lead assignment and priority suggestions.
- Follow-up task suggestions, reminders and overdue escalation.
- AI call/meeting summary and next-action drafts.
- Manager dashboards and sales forecast summaries.
- Role-aware access for Admin, Manager, Team Leader, Sales Executive and Channel Partner.

### B. Social media marketing automation (video 2)
- Project-wise content calendar for S.R. Developers projects.
- Draft captions, hashtags, post copy, short-video scripts and voiceover briefs.
- Competitor/content research with source links and human review.
- Reusable brand/project templates.
- Publishing integrations only after official platform permissions and account authorization are available.

### C. AI agent / Claude Code-style workflow (video 3)
- Controlled internal assistant for approved CRM tasks and reporting.
- Task orchestration with explicit permissions, audit logs and approval gates.
- Read-only reporting/research first; write actions added only after tests.
- No unrestricted computer control or sharing of credentials with agents.

## Delivery phases and exit criteria

1. Discovery and safety baseline (3–5 working days)
   - Inventory app modules, database schema, RLS, Edge Functions, workflows, secrets readiness and current deployment.
   - Verify a database backup before schema changes.
   - Produce a prioritized gap list and test plan.
   - Exit: baseline evidence and approved change plan.

2. Production foundation (1–2 weeks, dependent on credentials)
   - Resolve email delivery domain verification, Supabase deployment authorization, Firebase configuration and Android signing prerequisites.
   - Verify login, roles, sync, notification delivery and release build on test accounts/devices.
   - Exit: production release gates pass; no destructive data changes.

3. Sales AI foundations (2–3 weeks)
   - Implement lead scoring suggestions, call-summary drafts, follow-up recommendations and manager summaries.
   - Add audit logging, role checks, consent and human approval.
   - Exit: regression tests and user acceptance pass with synthetic/test data.

4. Marketing content workflow (1–2 weeks)
   - Project-aware content drafts, calendar, approval and export workflow.
   - Add platform publishing only when authorized API access is confirmed.
   - Exit: approved content can be generated and reviewed end-to-end.

5. Agent orchestration and hardening (2–3 weeks)
   - Permission-scoped agent tasks, action allowlists, approval checkpoints, logs, rate limits and failure handling.
   - Load/security tests and staged rollout.
   - Exit: no unapproved write actions; acceptance tests pass.

## Initial planning estimate
Approximately 8–12 weeks for the integrated scope, assuming timely access to required vendor accounts, verified credentials, approved API permissions and user acceptance. This is a planning estimate, not a guaranteed delivery date. External credential, domain verification, policy review or vendor approval delays can extend it.

## Known blockers from the current repository evidence (as of 6 Dec 2026)
- Latest recorded main-branch commit is 1c8481ea4de2abb0765972fa31324f7fb2a41b4e (28 Nov 2026); repository history should be rechecked before implementation.
- The 28 Nov release audit records missing GitHub secret GOOGLE_SERVICES_JSON_BASE64 for signed Android release.
- The same audit records Supabase CLI deployment blocked by HTTP 401 Invalid access token.
- The 5 Dec scheduled CRM email report run failed because Resend rejected delivery: gmail.com domain is not verified. A company-owned sending domain must be verified with the email provider.
- Live schema/backup, Edge Function deployment, real-device FCM delivery, and signed APK installation remain uncertified in the latest status record.
- Never paste secrets into issues, commits, chat or source files; add them only through the provider's secret manager.

## Next execution order
1. Refresh main branch, workflow and PR state; review current code and test coverage.
2. Verify backup and schema inventory; review RLS and Edge Functions.
3. Clear vendor credential/domain blockers using owner-managed secret settings.
4. Complete core CRM production acceptance tests.
5. Add AI features in isolated, reviewable increments.
