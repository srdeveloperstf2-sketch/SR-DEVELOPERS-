import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const webhook = fs.readFileSync(new URL('../supabase/functions/timelinesai-webhook/index.ts', import.meta.url), 'utf8');

test('TimelinesAI webhook logs message presence and only a masked phone suffix', () => {
  const receivedStart = webhook.indexOf('console.log("timelinesai-webhook: received", JSON.stringify({');
  const receivedEnd = webhook.indexOf('\n  }));', receivedStart);
  assert.ok(receivedStart >= 0 && receivedivedEnd > receivedivedStart, 'received-event log block must exist');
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
