import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync('supabase/functions/srd-openai-assistant/index.ts', 'utf8');
const config = fs.readFileSync('supabase/config.toml', 'utf8');

test('OpenAI Edge Function is JWT-protected and disabled by default', () => {
  assert.match(config, /\[functions\.srd-openai-assistant\]\s+verify_jwt = true/);
  assert.match(source, /OPENAI_API_ENABLED.*!== "true"/);
  assert.match(source, /No external request was made/);
});

test('OpenAI Edge Function verifies an active Admin server-side', () => {
  assert.match(source, /auth\.getUser\(\)/);
  assert.match(source, /from\("profiles"\)/);
  assert.match(source, /profile\.is_active !== true/);
  assert.match(source, /toLowerCase\(\) !== "admin"/);
});

test('OpenAI secret is server-only and request is bounded and read-only', () => {
  assert.match(source, /Deno\.env\.get\("OPENAI_API_KEY"\)/);
  assert.match(source, /body\.prompt\.length > 4000/);
  assert.match(source, /store: false/);
  assert.doesNotMatch(source, /service_role|\.insert\(|\.update\(|\.delete\(/);
});

test('OpenAI provider call is isolated to the server Responses endpoint', () => {
  assert.match(source, /https:\/\/api\.openai\.com\/v1\/responses/);
  assert.match(source, /Authorization.*Bearer/);
  assert.match(source, /AbortController/);
  assert.match(source, /No CRM write or tool execution/);
});

test('Master AI UI calls only the protected OpenAI Edge Function', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const master = fs.readFileSync('srd-master-agent.js', 'utf8');
  assert.match(html, /id="srdOpenAiPrompt"/);
  assert.match(html, /id="srdOpenAiRun"/);
  assert.match(master, /functions\.invoke\('srd-openai-assistant'/);
  assert.doesNotMatch(master, /OPENAI_API_KEY|api\.openai\.com/);
});
