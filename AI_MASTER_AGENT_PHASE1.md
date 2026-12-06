# SRD Autonomous AI — Master Agent Phase 1

## Status
- Version: 0.1.0 MVP
- Delivery: mobile-first, Admin-only interface in the existing CRM
- Cost target: ₹0; no paid API, subscription, or external model call
- Storage: task queue is local to the signed-in Admin's current device/browser
- CRM access: read-only snapshot from the authenticated, RLS-filtered cloud-hydrated cache (`window.srDb`), gated until all background pages finish loading (`window.srCloudFullyHydrated`)

## What works in this phase
1. Admin-only Master AI tab.
2. Accepts a plain-language instruction and creates a task.
3. Classifies tasks into Sales, Marketing, HR, Accounts, Technology, Security, or General.
4. Assigns a simple priority and flags sensitive actions that require Admin approval.
5. Tracks Queued / In Progress / Completed task states.
6. Generates a read-only CRM snapshot only after all authenticated Cloud Sync pages finish hydration.\n7. Adds read-only Sales and Marketing specialist agents for aggregate follow-up metrics and project-wise lead interest. Both use only the logged-in Admin's RLS-filtered cache and do not display customer phone numbers or names.

## Important limitations
- This is not AGI and does not yet call an LLM. Classification is deterministic keyword logic.
- Tasks are not yet synchronized between devices or users.
- It does not send messages, change leads, edit payments, deploy code, alter roles, or modify production data.
- CRM snapshot and specialist-agent counts are enabled only after all pages visible to the signed-in Admin have finished loading; cloud/RLS access still determines what records are visible.
- Do not put passwords, API keys, customer personal data, or other secrets into task text.

## Next safe phases
1. Add a dedicated ai_tasks table with owner-scoped RLS after schema backup and migration reconciliation.
2. Add a server-side orchestrator with strict tool allowlists, audit events, rate limits, and approval gates.
3. Connect a zero-cost local/open model only after checking available hosting/device capability; Android phone alone is not assumed to host a capable model.
4. Add specialist agents one by one, initially read-only.
5. Run security and regression tests before enabling any write action.
