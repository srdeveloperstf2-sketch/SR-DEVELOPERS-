import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const webhook = fs.readFileSync(new URL('../supabase/functions/timelinesai-webhook/index.ts', import.meta.url), 'utf8');

test('TimelinesAI webhook logs only phone/message presence and a masked phone suffix', () => {
  const logLines = webhook.split(/\r?\n/).filter(line => /console\.(?:log|info|warn|error)/.test(line)).join('\n');
  assert.match(logLines, /hasPhone:\s*!!phone/);
  assert.match(logLines, /hasText:\s*!!text/);
  assert.match(logLines, /phoneLast4:\s*last10\.slice\(-4\)/);
  assert.doesNotMatch(logLines, /\b(?:phone|text)\s*:\s*(?:phone|text)\b/);
});
