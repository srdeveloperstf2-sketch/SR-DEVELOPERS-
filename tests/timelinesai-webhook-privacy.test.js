import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const webhook = fs.readFileSync(new URL('../supabase/functions/timelinesai-webhook/index.ts', import.meta.url), 'utf8');

test('TimelinesAI webhook logs message presence and only a masked phone suffix', () => {
  const receivedStart = webhook.indexOf('console.log("timelinesai-webhook: received", JSON.stringify({');
  const receivedEnd = webhook.indexOf('\n  }));', receivedStart);
  assert.ok(receivedStart >= 0 && receivedEnd > receivedStart, 'received-event log block must exist');
  const receivedLog = webhook.slice(receivedStart, receivedEnd);
  assert.match(receivedLog, /hasPhone:\s*!!phone/);
  assert.match(receivedLog, /hasText:\s*!!text/);
  assert.doesNotMatch(receivedLog, /\bphone\s*:\s*phone\b/);
  assert.doesNotMatch(receivedLog, /\btext\s*:\s*text\b/);

  const createdLog = webhook.match(/console.log\("timelinesai-webhook: created lead", JSON.stringify\(\{[^}]*\}\)\);/);
  assert.ok(createdLog, 'created-lead log block must exist');
  assert.match(createdLog[0], /phoneLast4:\s*last10\.slice\(-4\)/);
  assert.doesNotMatch(createdLog[0], /\bphone\s*:\s*phone\b/);
});


test('webhook secret prefers header, warns on legacy query, and never logs secret values', () => {
  const headerSecret = webhook.indexOf('const headerSecret = req.headers.get("x-webhook-secret");');
  const legacyQuerySecret = webhook.indexOf('const legacyQuerySecret = new URL(req.url).searchParams.get("secret");');
  assert.ok(headerSecret >= 0 && legacyQuerySecret > headerSecret, 'header secret must be read before legacy query secret');
  assert.match(webhook, /const supplied = headerSecret \|\| legacyQuerySecret;/);
  assert.match(webhook, /if \(!headerSecret && legacyQuerySecret\)/);
  assert.match(webhook, /legacy query-secret auth used/);
  assert.match(webhook, /crypto\.subtle\.digest\("SHA-256"/);
  assert.match(webhook, /secretMatches = diff === 0;/);
  assert.doesNotMatch(webhook, /console\.(?:log|warn|error)[^;\n]*\b(?:expected|supplied|headerSecret|legacyQuerySecret)\b/);
});
