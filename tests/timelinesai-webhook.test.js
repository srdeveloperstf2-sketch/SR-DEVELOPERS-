import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const webhook = fs.readFileSync('supabase/functions/timelinesai-webhook/index.ts', 'utf8');

test('TimelinesAI webhook prefers the secret header and warns on legacy URL-secret use', () => {
  assert.match(webhook, /req\.headers\.get\("x-webhook-secret"\)/);
  assert.match(webhook, /searchParams\.get\("secret"\)/);
  assert.match(webhook, /const supplied = headerSecret \|\| legacyQuerySecret/);
  assert.match(webhook, /legacy query-secret auth used; migrate provider to x-webhook-secret header/);
});

test('TimelinesAI webhook compares authentication secrets without an early-exit string comparison', () => {
  assert.match(webhook, /crypto\.subtle\.digest\("SHA-256"/);
  assert.match(webhook, /for \(let i = 0; i < a\.length; i\+\+\) diff \|= a\[i\] \^ b\[i\]/);
  assert.match(webhook, /secretMatches = diff === 0/);
});

test('TimelinesAI webhook fails closed when the configured secret is missing or mismatched', () => {
  assert.match(webhook, /if \(!secretMatches\)/);
  assert.match(webhook, /new Response\("Not found", \{ status: 404, headers: corsHeaders \}\)/);
  assert.doesNotMatch(webhook, /console\.(?:log|warn|error)\([^\n]*(?:expected|supplied)\b/);
});

test('TimelinesAI webhook deduplicates repeated message identifiers before updating a lead', () => {
  assert.match(webhook, /history\.some\(item => String\(item\.uid \|\| ""\) === messageUid\)/);
  assert.match(webhook, /duplicate: true, lead_id: existing\.id/);
});

test('TimelinesAI webhook does not create a CRM lead for outbound messages without an existing lead', () => {
  assert.match(webhook, /eventType === "message:sent:new" \|\| fromMe/);
  assert.match(webhook, /ignored: "outgoing message without an existing CRM lead"/);
});

test('TimelinesAI webhook logs only bounded phone metadata for newly created leads', () => {
  assert.match(webhook, /phoneLast4: last10\.slice\(-4\)/);
  assert.doesNotMatch(webhook, /console\.log\([^\n]*JSON\.stringify\(\{[^\n]*phone\s*,/);
});
