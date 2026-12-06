# SRD Master AI — Claude / ChatGPT Bridge Phase 2 Design

## Status and scope
- Status: design specification only; this file does not connect Claude, call an LLM, deploy an Edge Function, or change production data.
- Target: continue inside the existing SRD CRM and existing `feature/srd-master-agent-core` branch.
- Budget gate: ₹0 until the owner explicitly approves a paid API request or hosting charge.
- Current Phase 1 remains deterministic, Admin-only, read-only for CRM analytics, and device-local for task storage.

## Two different connection goals

### A. Claude inside the SRD CRM (first practical integration)
The CRM UI calls a Supabase Edge Function. The Edge Function:
1. Verifies the Supabase access token and active Admin profile server-side.
2. Validates a small, explicit request schema and maximum input length.
3. Reads the Anthropic API key only from a server-side Supabase secret.
4. Calls the Anthropic Messages API only after an explicit owner-approved enable flag is set.
5. Returns model output as untrusted text; it never executes generated code or CRM mutations.
6. Writes a minimal audit event (actor, task ID, provider, timestamp, outcome, token usage if returned); never logs API keys or full customer records.

This is the first achievable provider integration, but Anthropic API usage is billed separately from a Claude Free/Pro chat subscription. Do not enable the provider or send requests until the owner approves the budget and supplies the key through a secure secret manager.

### B. ChatGPT can dispatch work to Claude
This is a separate integration. It requires a remotely hosted MCP server or another supported ChatGPT app/connector route, with authentication and tool allowlists. A Claude website account cannot simply be attached to ChatGPT as a Gmail-style account connection. Availability of custom MCP connectors depends on the ChatGPT account/workspace and current product support.

A CRM-only Claude Edge Function does not automatically make Claude callable from this ChatGPT conversation. Keep this distinction visible in the UI and documentation.

## Required security controls
- Never put Anthropic/OpenAI API keys in browser JavaScript, Android assets, localStorage, task text, GitHub commits, or chat messages.
- Store provider keys only as server-side secrets.
- Default provider state is disabled; no network call when disabled or when the owner has not approved paid use.
- Admin authentication and role checks happen on the server, not only by hiding a UI tab.
- Enforce request-size limits, per-user rate limits, timeouts, and safe error responses.
- Use a strict tool allowlist. Phase 2 is text-only and read-only; no SQL execution, shell execution, arbitrary URL fetch, customer messaging, payments, staff/role changes, publishing, or deployments.
- Treat model output as untrusted. Require human review before any action; do not auto-run code or generated SQL.
- Minimize CRM context. Send aggregate metrics or explicitly selected, redacted snippets only; never send full customer names, phone numbers, addresses, or financial records by default.
- Record audit metadata without storing secrets or unnecessary personal data.
- Add tests for unauthenticated access, non-Admin access, disabled-provider behavior, invalid input, oversized input, rate limits, timeout handling, and absence of client-side secrets.

## Implementation sequence
1. Keep the current Phase 1 PR draft and production branch unchanged.
2. Reconcile existing Supabase Edge Function conventions and RLS/auth helpers before writing the function.
3. Add the server-side function and tests in a separate, reviewable commit on the feature branch.
4. Verify static checks and CI; do not call Anthropic while provider is disabled.
5. Obtain owner approval for any API billing, then add the key as a Supabase secret using the secure dashboard/CLI flow (never in chat).
6. Run one minimal test with non-sensitive sample text and confirm cost/usage.
7. Only after review, consider a separate MCP server for ChatGPT-to-Claude dispatch.

## Acceptance criteria
- No API key appears in repository files or client bundles.
- Provider disabled by default and makes zero external calls.
- Only an authenticated active Admin can invoke the endpoint.
- No CRM writes or external side effects are possible in Phase 2.
- Automated security tests and Android packaging tests pass.
- Owner sees and approves any paid usage before the first billable request.

## Owner actions that may eventually be required
- Confirm whether any paid API usage is acceptable; default remains no.
- If approved, create/obtain an Anthropic API key in the Anthropic Console and add it to Supabase Secrets through a secure setup path. Never send the key to ChatGPT.
- If ChatGPT itself must call Claude, confirm the account supports a custom remote MCP connector and authorize that connector through ChatGPT's own connection flow.
